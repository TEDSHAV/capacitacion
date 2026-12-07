import { createAdminClient } from "@/utils/supabase/server";

/**
 * Sync bridge: when capacitacion's `ejecutado` step is toggled (manually or
 * auto-advanced), mirror the change into the shell's OSI status tables so the
 * shell's `consulta-osi` view stays in sync without any shell code changes.
 *
 * Both apps share the same Supabase project and capacitacion holds the
 * service-role key, so we write directly to:
 *   - `osi_sesion`         (per-session execution date)
 *   - `historial_cambios_estado` (per-session status history)
 *   - `ejecucion_osi`      (OSI-level id_estatus aggregation)
 *
 * All operations are best-effort: errors are logged but never thrown, so a
 * sync failure never blocks the capacitacion step toggle.
 */

// ─── Status IDs (conf_estatus, aligned with shell's OSI_PREVIEW_ESTATUS) ────
export const OSI_ESTATUS = {
  PENDIENTE: 10,
  EN_PROCESO: 11,
  EJECUTADO: 12,
  NO_EJECUTADA: 39,
  REAGENDADO: 46,
} as const;

// ─── Helpers ────────────────────────────────────────────────────────────────

function is_missing_column_error(error: {
  message?: string;
  code?: string;
} | null): boolean {
  if (!error) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return (
    msg.includes("fecha_ejecutada") ||
    msg.includes("ejecutada_en_fecha_planificada") ||
    (msg.includes("column") && msg.includes("does not exist")) ||
    error.code === "42703" ||
    error.code === "PGRST204"
  );
}

/**
 * Resolve the osi_sesion row for a given OSI + nro_sesion.
 * If no row exists, try to materialize one from ejecucion_osi.sesiones_programadas
 * (mirrors the shell's ensure_osi_sesiones_from_programadas behavior).
 * Returns { id, fecha, hora_inicio } or null if the session can't be resolved.
 */
export async function resolveOsiSesion(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  osiId: number,
  nroSesion: number,
): Promise<{
  id: number;
  fecha: string | null;
  hora_inicio: string | null;
  fecha_reagendada: string | null;
  hora_reagendada: string | null;
} | null> {
  // 1. Try existing osi_sesion row
  const { data: existing, error } = await admin
    .from("osi_sesion")
    .select("id, fecha, hora_inicio, fecha_reagendada, hora_reagendada")
    .eq("id_osi", osiId)
    .eq("nro_sesion", nroSesion)
    .maybeSingle();

  if (!error && existing) {
    const row = existing as {
      id: number;
      fecha: string | null;
      hora_inicio: string | null;
      fecha_reagendada?: string | null;
      hora_reagendada?: string | null;
    };
    return {
      id: row.id,
      fecha: row.fecha,
      hora_inicio: row.hora_inicio,
      fecha_reagendada: row.fecha_reagendada ?? null,
      hora_reagendada: row.hora_reagendada ?? null,
    };
  }

  // 2. Materialize from sesiones_programadas if possible
  const { data: osiRow } = await admin
    .from("ejecucion_osi")
    .select("sesiones_programadas")
    .eq("id", osiId)
    .maybeSingle();

  const programmed = Array.isArray(osiRow?.sesiones_programadas)
    ? (osiRow!.sesiones_programadas as Array<Record<string, unknown>>)
    : [];

  const entry = programmed.find(
    (_, i) => i + 1 === nroSesion, // sesiones_programadas is 0-indexed, nro_sesion is 1-indexed
  );
  // Also try matching by explicit nro_sesion field in the JSON
  const byField = programmed.find(
    (item) => Number(item.nro_sesion) === nroSesion,
  );
  const source = byField ?? entry;
  if (!source) return null;

  const fecha =
    typeof source.fecha === "string" ? source.fecha.trim() : "";
  if (!fecha) return null;

  const horaInicio =
    typeof source.hora_inicio === "string" ? source.hora_inicio : null;

  const { data: inserted, error: insertError } = await admin
    .from("osi_sesion")
    .upsert(
      {
        id_osi: osiId,
        nro_sesion: nroSesion,
        fecha,
        hora_inicio: horaInicio,
        created_at: new Date().toISOString(),
      },
      { onConflict: "id_osi,nro_sesion" },
    )
    .select("id, fecha, hora_inicio")
    .maybeSingle();

  if (insertError || !inserted) {
    console.error("[sync-osi-estatus] Error materializing osi_sesion:", insertError);
    return null;
  }

  return {
    id: inserted.id as number,
    fecha: inserted.fecha as string | null,
    hora_inicio: inserted.hora_inicio as string | null,
    fecha_reagendada: null,
    hora_reagendada: null,
  };
}

/**
 * Get the most recent status ID for an osi_sesion row.
 */
export async function getPreviousSessionStatus(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  sessionId: number,
): Promise<number | null> {
  const { data } = await admin
    .from("historial_cambios_estado")
    .select("id_estatus_nuevo")
    .eq("tabla_afectada", "osi_sesion")
    .eq("id_registro", sessionId)
    .order("fecha_cambio", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.id_estatus_nuevo as number | null) ?? null;
}

/**
 * Recalculate and update the OSI-level id_estatus based on how many sessions
 * have the `en_proceso` step (En proceso/Ejecutado) completed in capacitacion_proceso_steps.
 *
 *   ALL sessions en_proceso          → 12 (EJECUTADO)
 *   SOME sessions en_proceso         → 11 (EN_PROCESO)
 *   NONE sessions en_proceso:
 *     - ANY session rescheduled      → 46 (REAGENDADO)
 *     - ANY session unmarked by user → 39 (NO_EJECUTADA)
 *     - Otherwise                    → 10 (PENDIENTE)
 *
 * Skipped (no-op) when there are no seeded `en_proceso` step rows for the OSI,
 * to avoid clobbering shell-managed pre-execution statuses for legacy OSIs.
 */
export async function recalcOsiEstatusFromSteps(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  osiId: number,
): Promise<void> {
  try {
    // Count distinct sessions with an `en_proceso` step row, and how many are completed
    const { data: rows, error } = await admin
      .from("capacitacion_proceso_steps")
      .select("nro_sesion, completed, step_metadata")
      .eq("osi_id", osiId)
      .eq("step_key", "en_proceso");

    if (error) {
      console.error("[sync-osi-estatus] Error fetching ejecutado steps for recalc:", error);
      return;
    }

    if (!rows || rows.length === 0) {
      // No seeded steps — don't clobber existing shell-managed status
      return;
    }

    const totalSessions = new Set(rows.map((r) => r.nro_sesion as number)).size;
    const executedSessions = new Set(
      rows.filter((r) => r.completed === true).map((r) => r.nro_sesion as number),
    ).size;

    let newStatusId: number | null = null;
    if (executedSessions === totalSessions && totalSessions > 0) {
      newStatusId = OSI_ESTATUS.EJECUTADO;
    } else if (executedSessions > 0) {
      newStatusId = OSI_ESTATUS.EN_PROCESO;
    }

    const { data: currentOsi } = await admin
      .from("ejecucion_osi")
      .select("id_estatus, nro_osi_secuencial")
      .eq("id", osiId)
      .maybeSingle();

    // Provisional PEN- OSIs cannot be marked as EJECUTADO (12) in shell tables
    const nro = String(currentOsi?.nro_osi_secuencial ?? "").trim();
    if (newStatusId === OSI_ESTATUS.EJECUTADO && /^PEN-/i.test(nro)) {
      return;
    }

    if (newStatusId === null) {
      // When NO sessions are completed, do NOT touch ejecucion_osi with REAGENDADO or NO_EJECUTADA.
      // Rescheduling/unmarking states belong strictly in capacitacion_proceso_steps and capacitacion_osi_notas.
      // Only revert to PENDIENTE if it was previously marked as EJECUTADO or EN_PROCESO.
      if (
        currentOsi?.id_estatus === OSI_ESTATUS.EJECUTADO ||
        currentOsi?.id_estatus === OSI_ESTATUS.EN_PROCESO
      ) {
        newStatusId = OSI_ESTATUS.PENDIENTE;
      } else {
        // Leave ejecucion_osi untouched
        return;
      }
    }

    if (newStatusId !== null) {
      const now = new Date().toISOString();
      const { error: updateError } = await admin
        .from("ejecucion_osi")
        .update({ id_estatus: newStatusId, status_changed_at: now })
        .eq("id", osiId);

      if (updateError) {
        console.error("[sync-osi-estatus] Error updating ejecucion_osi.id_estatus:", updateError);
      }
    }
  } catch (err) {
    console.error("[sync-osi-estatus] Unexpected error in recalcOsiEstatusFromSteps:", err);
  }
}

// ─── Main sync entry point ──────────────────────────────────────────────────

/**
 * Sync a single session's `ejecutado` toggle to the shell's tables.
 *
 * @param osiId         ejecucion_osi.id
 * @param nroSesion     session number (1-indexed)
 * @param completed     true = step was marked, false = step was unmarked
 * @param sessionDate   the session's planned date (ISO string or YYYY-MM-DD),
 *                      used as fecha_ejecutada when marking. Falls back to today.
 * @param isRescheduled whether unmarking was due to rescheduling (sets status to REAGENDADO instead of NO_EJECUTADA)
 */
export async function syncOsiEjecutadoToShell(
  osiId: number,
  nroSesion: number,
  completed: boolean,
  sessionDate?: string | null,
  isRescheduled?: boolean,
): Promise<void> {
  if (!Number.isFinite(osiId) || osiId <= 0) return;

  try {
    const admin = await createAdminClient();

    // Guard: provisional PEN- OSIs must never be marked as executed in shell tables
    if (completed) {
      const { data: osiRow } = await admin
        .from("ejecucion_osi")
        .select("nro_osi_secuencial")
        .eq("id", osiId)
        .maybeSingle();

      const nroOsi = String(osiRow?.nro_osi_secuencial ?? "").trim();
      if (/^PEN-/i.test(nroOsi)) {
        return;
      }
    }

    // 1. Resolve the osi_sesion row (materialize from sesiones_programadas if needed)
    const session = await resolveOsiSesion(admin, osiId, nroSesion);

    if (session) {
      // 2. Update osi_sesion execution date columns
      const todayStr = new Date().toISOString().split("T")[0];
      const fechaEjecutada = completed
        ? (
            sessionDate?.split("T")[0] ||
            session.fecha_reagendada?.split("T")[0] ||
            session.fecha?.split("T")[0] ||
            todayStr
          )
        : null;

      const { error: sesionError } = await admin
        .from("osi_sesion")
        .update({
          fecha_ejecutada: fechaEjecutada,
          ejecutada_en_fecha_planificada: completed
            ? fechaEjecutada === session.fecha?.split("T")[0]
            : null,
        })
        .eq("id", session.id);

      if (sesionError && !is_missing_column_error(sesionError)) {
        console.error("[sync-osi-estatus] Error updating osi_sesion:", sesionError);
      }
      // If missing-column error, the migration hasn't been applied — skip
      // gracefully, status history below still gets written.

      // 3. Insert status history row
      const prevStatusId = await getPreviousSessionStatus(admin, session.id);
      let newStatusId: number;
      if (completed) {
        newStatusId = OSI_ESTATUS.EJECUTADO;
      } else if (isRescheduled) {
        newStatusId = OSI_ESTATUS.REAGENDADO;
      } else {
        newStatusId = OSI_ESTATUS.NO_EJECUTADA;
      }

      const { error: historyError } = await admin
        .from("historial_cambios_estado")
        .insert({
          tabla_afectada: "osi_sesion",
          id_registro: session.id,
          id_estatus_anterior: prevStatusId,
          id_estatus_nuevo: newStatusId,
          fecha_cambio: new Date().toISOString(),
          id_usuario_cambio: null, // no reliable user context in server action
        });

      if (historyError) {
        console.error("[sync-osi-estatus] Error inserting historial_cambios_estado:", historyError);
      }

      // 3b. Sync ejecucion_osi.fecha_inicio_real / fecha_fin_real from sessions
      // (preferring actual fecha_ejecutada, falling back to planned fecha).
      const { data: allSessions } = await admin
        .from("osi_sesion")
        .select("fecha_ejecutada, fecha")
        .eq("id_osi", osiId);

      if (allSessions && allSessions.length > 0) {
        const effectiveDates = allSessions
          .map((s) => (s.fecha_ejecutada || s.fecha || "").split("T")[0])
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
          .sort();
        if (effectiveDates.length > 0) {
          const { error: osiDateErr } = await admin
            .from("ejecucion_osi")
            .update({
              fecha_inicio_real: effectiveDates[0],
              fecha_fin_real: effectiveDates[effectiveDates.length - 1],
            })
            .eq("id", osiId);
          if (osiDateErr) {
            console.error("[sync-osi-estatus] Error updating ejecucion_osi dates:", osiDateErr);
          }
        }
      }
    }

    // 4. Recalculate OSI-level status from all sessions' ejecutado steps
    await recalcOsiEstatusFromSteps(admin, osiId);
  } catch (err) {
    console.error("[sync-osi-estatus] Unexpected error in syncOsiEjecutadoToShell:", err);
  }
}
