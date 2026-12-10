"use server";

import { after } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import {
  ProcesoPhase,
  getStepKeys,
  isAutoStep,
  getPhaseForStep,
  isAutoStepUnified,
  requiresStepInput,
  ALL_STEPS,
  isPostServiceOrSubsequentStep,
} from "@/lib/proceso-steps";
import type { OSIAttachment, OSISesion, OSIManagement, OSIFilters, SeguimientoPrefetchRows } from "@/types";
import { getOSIsForManagement } from "@/app/actions/osi";
import {
  syncOsiEjecutadoToShell,
  recalcOsiEstatusFromSteps,
  resolveOsiSesion,
  getPreviousSessionStatus,
  OSI_ESTATUS,
} from "@/lib/sync/sync-osi-estatus";
import { addOsiNota } from "@/app/actions/capacitacion-osi-notas";
import { createOsiComment } from "@/lib/comments/create-osi-comment";
import { getSessionCount, resolveEffectiveSession, type RawOsiSesionDateFields } from "@/lib/osi-utils";

/**
 * Returns current date in Venezuela timezone (America/Caracas, UTC-4) as YYYY-MM-DD.
 */
function getCaracasTodayStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ProcesoStepRecord {
  id: number;
  osi_id: number;
  nro_sesion: number;
  phase: string;
  step_key: string;
  completed: boolean;
  completed_at: string | null;
  completed_by: string | null;
  notes: string | null;
  step_metadata?: Record<string, unknown> | null;
}

export interface ListaAsistenciaInfo {
  attachment_received: boolean;
  attachment_received_at: string | null;
  attachments: OSIAttachment[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

type OsiSesionRowFull = RawOsiSesionDateFields & {
  id?: number;
  nro_sesion: number;
};

/**
 * Resolve the sessions for an OSI using a priority fallback chain:
 *   1. desglose_recursos_sesiones (JSONB array on the view — has costs)
 *   2. sesiones_programadas (JSONB array on ejecucion_osi)
 *   3. osi_sesion table (relational fallback)
 * Always overlays effective rescheduled dates from osi_sesion / capacitacion_proceso_steps.
 */
function resolveSessions(
  osi: {
    desglose_recursos_sesiones?: OSISesion[] | unknown[] | null;
    sesiones_programadas?: unknown[] | null;
    sesiones_ejecucion?: number | null;
    sesiones_solped?: number | null;
  },
  osiSesionRows?: OsiSesionRowFull[],
  osiStepsMap?: Map<number, Map<string, ProcesoStepRecord>>,
): { nro_sesion: number; fecha: string | null; hora_inicio: string | null; hora_fin: string | null }[] {
  let resolved: { nro_sesion: number; fecha: string | null; hora_inicio: string | null; hora_fin: string | null }[] = [];

  // 1. desglose_recursos_sesiones
  const desglose = osi.desglose_recursos_sesiones;
  if (Array.isArray(desglose) && desglose.length > 0) {
    resolved = desglose.map((s) => {
      const row = s as Record<string, unknown>;
      return {
        nro_sesion: (row.nro_sesion as number) ?? 1,
        fecha: (row.fecha as string) ?? null,
        hora_inicio: (row.hora_inicio as string) ?? null,
        hora_fin: (row.hora_fin as string) ?? null,
      };
    });
  } else if (Array.isArray(osi.sesiones_programadas) && osi.sesiones_programadas.length > 0) {
    resolved = osi.sesiones_programadas.map((s, i) => {
      const row = s as Record<string, unknown>;
      return {
        nro_sesion: (row.nro_sesion as number) ?? i + 1,
        fecha: (row.fecha as string) ?? null,
        hora_inicio: (row.hora_inicio as string) ?? null,
        hora_fin: (row.hora_fin as string) ?? null,
      };
    });
  } else if (osiSesionRows && osiSesionRows.length > 0) {
    resolved = osiSesionRows.map((s) => ({
      nro_sesion: s.nro_sesion,
      fecha: s.fecha ?? null,
      hora_inicio: s.hora_inicio ?? null,
      hora_fin: s.hora_fin ?? null,
    }));
  } else {
    resolved = [{ nro_sesion: 1, fecha: null, hora_inicio: null, hora_fin: null }];
  }

  // Pad up to getSessionCount(osi) so undated contracted sessions are not omitted
  const count = getSessionCount(osi);
  if (count > resolved.length) {
    const existing = new Set(resolved.map((s) => s.nro_sesion));
    for (let i = 1; i <= count; i++) {
      if (!existing.has(i)) {
        resolved.push({
          nro_sesion: i,
          fecha: null,
          hora_inicio: null,
          hora_fin: null,
        });
      }
    }
    resolved.sort((a, b) => (a.nro_sesion ?? 0) - (b.nro_sesion ?? 0));
  }

  const osiSesByNro = new Map((osiSesionRows || []).map((r) => [r.nro_sesion, r]));
  return resolved.map((s) => {
    const osiSes = osiSesByNro.get(s.nro_sesion) ?? null;
    const enProcStep = osiStepsMap?.get(s.nro_sesion)?.get("en_proceso") ?? null;
    const eff = resolveEffectiveSession({
      osiSesion: osiSes,
      stepInfo: enProcStep,
      fallbackFecha: s.fecha,
      fallbackHoraInicio: s.hora_inicio,
      fallbackHoraFin: s.hora_fin,
    });
    return {
      nro_sesion: s.nro_sesion,
      fecha: eff.fecha,
      hora_inicio: eff.hora_inicio,
      hora_fin: eff.hora_fin,
    };
  });
}

/**
 * Build an OSISesion[] for an OSI using the same priority chain as getOSISessions,
 * reusing pre-fetched osi_sesion rows and overlaying effective rescheduled dates.
 */
function toOSISessions(
  osi: {
    desglose_recursos_sesiones?: OSISesion[] | unknown[] | null;
    sesiones_programadas?: unknown[] | null;
    sesiones_ejecucion?: number | null;
    sesiones_solped?: number | null;
  },
  osiSesionRows?: OsiSesionRowFull[],
  osiStepsMap?: Map<number, Map<string, ProcesoStepRecord>>,
): OSISesion[] {
  let resolved: OSISesion[] = [];

  // 1. desglose_recursos_sesiones (already full OSISesion[] shape from the view)
  const desglose = osi.desglose_recursos_sesiones;
  if (Array.isArray(desglose) && desglose.length > 0) {
    resolved = [...(desglose as OSISesion[])];
  } else if (Array.isArray(osi.sesiones_programadas) && osi.sesiones_programadas.length > 0) {
    resolved = osi.sesiones_programadas.map((s, i) => {
      const row = s as Record<string, unknown>;
      return {
        id: i,
        id_sesion: i + 1,
        nro_sesion: (row.nro_sesion as number) ?? i + 1,
        fecha: (row.fecha as string) ?? null,
        hora_inicio: (row.hora_inicio as string) ?? null,
        hora_fin: (row.hora_fin as string) ?? null,
        costo_traslado: null,
        costo_impresion_material: null,
        horas_honorarios_instructor: null,
        tarifa_hora_honorarios: null,
        costo_honorarios_instructor: null,
      };
    });
  } else if (osiSesionRows && osiSesionRows.length > 0) {
    resolved = osiSesionRows.map((s) => ({
      id: s.id ?? s.nro_sesion,
      id_sesion: s.id ?? s.nro_sesion,
      nro_sesion: s.nro_sesion,
      fecha: s.fecha ?? null,
      hora_inicio: s.hora_inicio ?? null,
      hora_fin: s.hora_fin ?? null,
      costo_traslado: null,
      costo_impresion_material: null,
      horas_honorarios_instructor: null,
      tarifa_hora_honorarios: null,
      costo_honorarios_instructor: null,
    }));
  } else {
    resolved = [{
      id: 0,
      id_sesion: 1,
      nro_sesion: 1,
      fecha: null,
      hora_inicio: null,
      hora_fin: null,
      costo_traslado: null,
      costo_impresion_material: null,
      horas_honorarios_instructor: null,
      tarifa_hora_honorarios: null,
      costo_honorarios_instructor: null,
    }];
  }

  // Pad up to getSessionCount(osi) so undated contracted sessions are not omitted
  const count = getSessionCount(osi);
  if (count > resolved.length) {
    const existing = new Set(resolved.map((s) => s.nro_sesion));
    for (let i = 1; i <= count; i++) {
      if (!existing.has(i)) {
        resolved.push({
          id: i,
          id_sesion: i,
          nro_sesion: i,
          fecha: null,
          hora_inicio: null,
          hora_fin: null,
          costo_traslado: null,
          costo_impresion_material: null,
          horas_honorarios_instructor: null,
          tarifa_hora_honorarios: null,
          costo_honorarios_instructor: null,
        });
      }
    }
    resolved.sort((a, b) => (a.nro_sesion ?? 0) - (b.nro_sesion ?? 0));
  }

  const osiSesByNro = new Map((osiSesionRows || []).map((r) => [r.nro_sesion, r]));
  return resolved.map((s) => {
    const nro = s.nro_sesion ?? 1;
    const osiSes = osiSesByNro.get(nro) ?? null;
    const enProcStep = osiStepsMap?.get(nro)?.get("en_proceso") ?? null;
    const eff = resolveEffectiveSession({
      osiSesion: osiSes,
      stepInfo: enProcStep,
      fallbackFecha: s.fecha,
      fallbackHoraInicio: s.hora_inicio,
      fallbackHoraFin: s.hora_fin,
    });
    return {
      ...s,
      fecha: eff.fecha,
      fecha_planificada: eff.fecha_planificada,
      fecha_reagendada: eff.fecha_reagendada,
      is_rescheduled: eff.is_rescheduled,
      hora_inicio: eff.hora_inicio,
      hora_fin: eff.hora_fin,
    };
  });
}

// ─── Step CRUD ───────────────────────────────────────────────────────────────

/**
 * Fetch step completion records for a single OSI/session/phase.
 */
export async function getProcesoSteps(
  osiId: number,
  phase: ProcesoPhase,
  nroSesion: number = 1,
): Promise<ProcesoStepRecord[]> {
  if (!Number.isFinite(osiId) || osiId <= 0) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("capacitacion_proceso_steps")
      .select("*")
      .eq("osi_id", osiId)
      .eq("phase", phase)
      .eq("nro_sesion", nroSesion)
      .order("step_key", { ascending: true });

    if (error) {
      console.error("Error fetching proceso steps:", error);
      return [];
    }
    return (data || []) as ProcesoStepRecord[];
  } catch (err) {
    console.error("Unexpected error in getProcesoSteps:", err);
    return [];
  }
}

/**
 * Batch fetch step completion records for multiple OSIs in a phase (all sessions).
 * Returns a nested map: osiId → nroSesion → stepKey → record.
 */
export async function getProcesoStepsBatch(
  osiIds: number[],
  phase: ProcesoPhase,
): Promise<Map<number, Map<number, Record<string, ProcesoStepRecord>>>> {
  const result = new Map<number, Map<number, Record<string, ProcesoStepRecord>>>();
  if (!osiIds.length) return result;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("capacitacion_proceso_steps")
      .select("*")
      .in("osi_id", osiIds)
      .eq("phase", phase);

    if (error) {
      console.error("Error fetching proceso steps batch:", error);
      return result;
    }

    for (const row of (data || []) as ProcesoStepRecord[]) {
      let osiMap = result.get(row.osi_id);
      if (!osiMap) {
        osiMap = new Map();
        result.set(row.osi_id, osiMap);
      }
      let sessionMap = osiMap.get(row.nro_sesion);
      if (!sessionMap) {
        sessionMap = {};
        osiMap.set(row.nro_sesion, sessionMap);
      }
      sessionMap[row.step_key] = row;
    }
    return result;
  } catch (err) {
    console.error("Unexpected error in getProcesoStepsBatch:", err);
    return result;
  }
}

/**
 * Seed all step rows for an OSI/session/phase if they don't exist yet.
 */
export async function ensureProcesoStepsExist(
  osiId: number,
  phase: ProcesoPhase,
  nroSesion: number = 1,
): Promise<void> {
  if (!Number.isFinite(osiId) || osiId <= 0) return;
  const stepKeys = getStepKeys(phase);
  if (!stepKeys.length) return;

  try {
    const supabase = await createClient();
    const rows = stepKeys.map((key) => ({
      osi_id: osiId,
      nro_sesion: nroSesion,
      phase,
      step_key: key,
      completed: false,
    }));

    const { error } = await supabase
      .from("capacitacion_proceso_steps")
      .upsert(rows, { onConflict: "osi_id,nro_sesion,phase,step_key", ignoreDuplicates: true });

    if (error) {
      console.error("Error seeding proceso steps:", error);
    }
  } catch (err) {
    console.error("Unexpected error in ensureProcesoStepsExist:", err);
  }
}

/**
 * Toggle a step's completion state for an OSI/session/phase.
 * Auto steps cannot be toggled manually.
 */
export async function toggleProcesoStep(
  osiId: number,
  phase: ProcesoPhase,
  stepKey: string,
  nroSesion: number = 1,
  notes?: string,
  metadata?: Record<string, unknown>,
): Promise<{ success: boolean; completed?: boolean; autoCompletedEnProceso?: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }
  if (isAutoStep(phase, stepKey)) {
    return { success: false, error: "Este paso es automático y no puede ser modificado manualmente" };
  }

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id ?? null;

    // Ensure rows exist
    await ensureProcesoStepsExist(osiId, phase, nroSesion);

    // Fetch current state
    const { data: existing, error: fetchError } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, completed, step_metadata, notes")
      .eq("osi_id", osiId)
      .eq("phase", phase)
      .eq("nro_sesion", nroSesion)
      .eq("step_key", stepKey)
      .maybeSingle();

    if (fetchError) {
      console.error("Error fetching step for toggle:", fetchError);
      return { success: false, error: "Error al buscar el paso" };
    }

    const currentlyCompleted = !!existing?.completed;
    const newCompleted = !currentlyCompleted;
    const now = new Date().toISOString();

    // For steps that require input (e.g. nro guía), notes must be non-empty when marking complete
    if (newCompleted && requiresStepInput(stepKey) && !notes?.trim()) {
      return { success: false, error: "Debe ingresar el número de guía" };
    }

    const existingMeta = (existing?.step_metadata as Record<string, unknown> | null) || {};
    let finalNotes: string | null = null;
    const finalMetadata: Record<string, unknown> = { ...existingMeta };

    if (newCompleted) {
      finalNotes = notes ?? null;
      if (metadata) {
        Object.assign(finalMetadata, metadata);
      }
      if (notes?.trim() && !finalMetadata.guia && stepKey === "sobre_enviado_zoom") {
        finalMetadata.guia = notes.trim();
      }
      if (stepKey === "en_proceso") {
        finalMetadata.unmarked_by_user = false;
        finalMetadata.is_rescheduled = false;
      }
    } else {
      // Unmarking
      if (stepKey === "en_proceso") {
        finalNotes = notes?.trim() || existing?.notes || "Desmarcado manual";
        finalMetadata.unmarked_by_user = true;
        finalMetadata.unmark_reason = finalNotes;
        finalMetadata.unmarked_at = now;
        finalMetadata.unmarked_by = userId;
      } else {
        finalNotes = null;
        delete finalMetadata.guia;
        delete finalMetadata.tipo_envio;
      }
    }

    if (existing) {
      const { error: updateError } = await supabase
        .from("capacitacion_proceso_steps")
        .update({
          completed: newCompleted,
          completed_at: newCompleted ? now : null,
          completed_by: newCompleted ? userId : null,
          notes: finalNotes,
          step_metadata: finalMetadata,
        })
        .eq("id", existing.id);

      if (updateError) {
        console.error("Error toggling step:", updateError);
        return { success: false, error: "Error al actualizar el paso" };
      }
    } else {
      const { error: insertError } = await supabase
        .from("capacitacion_proceso_steps")
        .insert({
          osi_id: osiId,
          nro_sesion: nroSesion,
          phase,
          step_key: stepKey,
          completed: newCompleted,
          completed_at: newCompleted ? now : null,
          completed_by: newCompleted ? userId : null,
          notes: finalNotes,
          step_metadata: finalMetadata,
        });

      if (insertError) {
        console.error("Error inserting step:", insertError);
        return { success: false, error: "Error al crear el paso" };
      }
    }

    // Attachment steps (lista_asistencia, calificacion, material_fotografico) are session-specific.
    // Each session must have its own physical evidence uploaded, so we do NOT propagate them across sessions.

    // Sync `en_proceso` step (En proceso/Ejecutado) to the shell's OSI status tables
    // (best-effort). Marking = EJECUTADO, unmarking = NO_EJECUTADA. The sync resolves
    // the session date internally from osi_sesion / sesiones_programadas.
    if (stepKey === "en_proceso") {
      await syncOsiEjecutadoToShell(osiId, nroSesion, newCompleted).catch((err) =>
        console.error("[toggleProcesoStep] syncOsiEjecutadoToShell failed:", err),
      );
    }

    // Guard clause: if any post-service or subsequent execution step is marked completed,
    // that is definitive proof the service took place. Auto-mark `en_proceso` as completed.
    let autoCompletedEnProceso = false;
    if (newCompleted && isPostServiceOrSubsequentStep(stepKey)) {
      const { data: enProcesoRow } = await supabase
        .from("capacitacion_proceso_steps")
        .select("id, completed, step_metadata")
        .eq("osi_id", osiId)
        .eq("phase", "ejecucion")
        .eq("nro_sesion", nroSesion)
        .eq("step_key", "en_proceso")
        .maybeSingle();

      if (!enProcesoRow?.completed) {
        const enProcesoMeta = (enProcesoRow?.step_metadata as Record<string, unknown> | null) || {};
        await supabase
          .from("capacitacion_proceso_steps")
          .upsert(
            {
              osi_id: osiId,
              nro_sesion: nroSesion,
              phase: "ejecucion",
              step_key: "en_proceso",
              completed: true,
              completed_at: now,
              completed_by: userId,
              step_metadata: {
                ...enProcesoMeta,
                unmarked_by_user: false,
                is_rescheduled: false,
                auto_completed_reason: `Guard clause triggered by ${stepKey}`,
              },
            },
            { onConflict: "osi_id,nro_sesion,phase,step_key" },
          );

        await syncOsiEjecutadoToShell(osiId, nroSesion, true).catch((err) =>
          console.error("[toggleProcesoStep] guard clause syncOsiEjecutadoToShell failed:", err),
        );
        autoCompletedEnProceso = true;
      }
    }

    clearSeguimientoServerCache();
    return {
      success: true,
      completed: newCompleted,
      autoCompletedEnProceso,
    };
  } catch (err) {
    console.error("Unexpected error in toggleProcesoStep:", err);
    return { success: false, error: "Error inesperado" };
  }
}

// ─── Auto-advance for Ejecucion ──────────────────────────────────────────────

/**
 * Result of auto-advancing ejecucion steps for a batch of OSIs.
 * - stepsByOsi: osiId → nroSesion → stepKey → record (reflects post-upsert state,
 *   including seeded rows and auto-completed en_proceso).
 * - sessionsByOsi: osiId → sessions[] (resolved via the same priority chain as
 *   getOSISessions, reusing the osi_sesion rows already fetched here).
 */
export interface AutoAdvanceResult {
  stepsByOsi: Map<number, Map<number, Record<string, ProcesoStepRecord>>>;
  sessionsByOsi: Map<number, OSISesion[]>;
}

/**
 * Auto-advance ejecucion steps for a batch of OSIs, per-session:
 *   - Ensure all step rows exist (seeds rows for old OSIs predating the steps system)
 *   - If session fecha is today or past, mark "en_proceso" (En proceso/Ejecutado) as completed
 *
 * Seeding is done in a SINGLE batch upsert (ignoreDuplicates) instead of one
 * round-trip per session/phase, and the function returns the steps + sessions
 * maps it already builds internally so callers don't need to re-fetch them.
 *
 * Uses admin client to avoid RLS issues on bulk operations.
 */
export async function autoAdvanceEjecucionSteps(
  osis: {
    id_osi: number;
    nro_osi?: string | null;
    fecha_inicio_real?: string | null;
    desglose_recursos_sesiones?: OSISesion[] | unknown[] | null;
    sesiones_programadas?: unknown[] | null;
    sesiones_ejecucion?: number | null;
    sesiones_solped?: number | null;
  }[],
  prefetched?: SeguimientoPrefetchRows,
): Promise<AutoAdvanceResult> {
  const emptyResult: AutoAdvanceResult = {
    stepsByOsi: new Map(),
    sessionsByOsi: new Map(),
  };
  if (!osis.length) return emptyResult;

  try {
    const admin = await createAdminClient();
    const todayStr = getCaracasTodayStr();

    // Fetch osi_sesion rows and existing step rows in parallel for all OSIs
    const osiIds = osis.map((o) => o.id_osi);
    const osiSesionByOsi = new Map<number, OsiSesionRowFull[]>();
    let existingSteps: ProcesoStepRecord[] | null = null;
    const osiSingleFacilitador = new Set<number>();

    // Build mapping for sequential nro_osi numbers to query certificates
    const nroOsiIntToIds = new Map<number, number[]>();
    const addNroMapping = (num: number, id: number) => {
      const existing = nroOsiIntToIds.get(num);
      if (existing) {
        if (!existing.includes(id)) existing.push(id);
      } else {
        nroOsiIntToIds.set(num, [id]);
      }
    };

    for (const o of osis) {
      const digits = o.nro_osi ? String(o.nro_osi).replace(/[^\d]/g, "") : "";
      if (digits) {
        addNroMapping(parseInt(digits, 10), o.id_osi);
      }
    }

    const certsByOsiId = new Map<number, Array<{ created_at: string; fecha_emision: string | null }>>();

    try {
      type Rows = { data: unknown[] | null };
      const initialNros = Array.from(nroOsiIntToIds.keys());
      let sesionResult: Rows;
      let stepsResult: Rows;
      let assignmentsResult: Rows;
      let ejecResult: Rows;
      let certRowsRaw: { nro_osi: number; created_at: string; fecha_emision: string | null }[] = [];
      let certCoveredNros = new Set<number>();

      if (prefetched) {
        // Rows were already fetched in the list query's parallel batch — no roundtrip.
        sesionResult = { data: prefetched.sesionRows };
        stepsResult = { data: prefetched.stepRows };
        assignmentsResult = { data: prefetched.assignmentRows };
        ejecResult = { data: prefetched.ejecRows };
        certRowsRaw = prefetched.certRows;
        certCoveredNros = new Set(prefetched.certNros);
      } else {
        // All reads in ONE parallel batch (certificados no longer waits for ejecucion_osi).
        const [s, st, a, e, c] = await Promise.all([
          admin
            .from("osi_sesion")
            .select("id, id_osi, nro_sesion, fecha, hora_inicio, hora_fin, fecha_ejecutada, fecha_reagendada, hora_reagendada, reagenda_count")
            .in("id_osi", osiIds)
            .order("nro_sesion", { ascending: true }),
          admin
            .from("capacitacion_proceso_steps")
            .select("*")
            .in("osi_id", osiIds),
          admin
            .from("facilitador_osi_assignments")
            .select("osi_id, facilitador_id, nro_sesion")
            .in("osi_id", osiIds)
            .eq("is_active", true),
          admin
            .from("ejecucion_osi")
            .select("id, nro_osi_secuencial")
            .in("id", osiIds),
          initialNros.length > 0
            ? admin
                .from("certificados")
                .select("nro_osi, created_at, fecha_emision")
                .in("nro_osi", initialNros)
                .is("motivo_anulacion", null)
            : Promise.resolve({ data: [] }),
        ]);
        sesionResult = s;
        stepsResult = st;
        assignmentsResult = a;
        ejecResult = e;
        certRowsRaw = (c.data || []) as typeof certRowsRaw;
        certCoveredNros = new Set(initialNros);
      }

      if (ejecResult.data) {
        for (const row of ejecResult.data as { id: number; nro_osi_secuencial: string | number | null }[]) {
          if (row.nro_osi_secuencial) {
            const num = parseInt(String(row.nro_osi_secuencial).replace(/[^\d]/g, ""), 10);
            if (num) {
              addNroMapping(num, row.id);
            }
          }
        }
      }

      // Rare: ejecucion_osi.nro_osi_secuencial differs from the OSI's own number.
      // Only then do we need a follow-up certificados query.
      const extraNros = Array.from(nroOsiIntToIds.keys()).filter((n) => !certCoveredNros.has(n));
      if (extraNros.length > 0) {
        const { data: extraCerts } = await admin
          .from("certificados")
          .select("nro_osi, created_at, fecha_emision")
          .in("nro_osi", extraNros)
          .is("motivo_anulacion", null);
        certRowsRaw = [...certRowsRaw, ...((extraCerts || []) as typeof certRowsRaw)];
      }

      {
        for (const c of certRowsRaw) {
          if (c.nro_osi == null) continue;
          const targetIds = nroOsiIntToIds.get(c.nro_osi) || [];
          for (const osiId of targetIds) {
            const list = certsByOsiId.get(osiId) || [];
            list.push({ created_at: c.created_at, fecha_emision: c.fecha_emision ?? null });
            certsByOsiId.set(osiId, list);
          }
        }
      }

      if (assignmentsResult.data) {
        const assignmentsByOsi = new Map<number, Array<{ facilitador_id: number; nro_sesion: number | null }>>();
        for (const a of assignmentsResult.data as { osi_id: number; facilitador_id: number; nro_sesion: number | null }[]) {
          const list = assignmentsByOsi.get(a.osi_id) || [];
          list.push(a);
          assignmentsByOsi.set(a.osi_id, list);
        }
        for (const [osiId, list] of assignmentsByOsi.entries()) {
          const hasAllSessionsAssignment = list.some((a) => a.nro_sesion === null);
          const uniqueFacilitators = new Set(list.map((a) => a.facilitador_id));
          if (hasAllSessionsAssignment || uniqueFacilitators.size === 1) {
            osiSingleFacilitador.add(osiId);
          }
        }
      }

      if (sesionResult.data) {
        for (const row of sesionResult.data as (OsiSesionRowFull & { id_osi: number })[]) {
          const list = osiSesionByOsi.get(row.id_osi) || [];
          list.push({
            id: row.id,
            nro_sesion: row.nro_sesion,
            fecha: row.fecha,
            hora_inicio: row.hora_inicio,
            hora_fin: row.hora_fin,
            fecha_ejecutada: row.fecha_ejecutada,
            fecha_reagendada: row.fecha_reagendada ?? null,
            hora_reagendada: row.hora_reagendada ?? null,
            reagenda_count: row.reagenda_count ?? 0,
          });
          osiSesionByOsi.set(row.id_osi, list);
        }
      }
      existingSteps = stepsResult.data as ProcesoStepRecord[] | null;
    } catch (e) {
      console.error("Error fetching osi_sesion or steps for auto-advance:", e);
    }

    // Build lookup: osiId → nroSesion → stepKey → record
    const stepsLookup = new Map<number, Map<number, Map<string, ProcesoStepRecord>>>();
    for (const row of (existingSteps || []) as ProcesoStepRecord[]) {
      let osiMap = stepsLookup.get(row.osi_id);
      if (!osiMap) {
        osiMap = new Map();
        stepsLookup.set(row.osi_id, osiMap);
      }
      let sessionMap = osiMap.get(row.nro_sesion);
      if (!sessionMap) {
        sessionMap = new Map();
        osiMap.set(row.nro_sesion, sessionMap);
      }
      sessionMap.set(row.step_key, row);
    }

    // Collect ALL missing step rows across OSIs/sessions/phases for a single batch upsert.
    const seedRows: {
      osi_id: number;
      nro_sesion: number;
      phase: string;
      step_key: string;
      completed: boolean;
    }[] = [];

    // Auto-advance upserts (en_proceso)
    const upserts: {
      osi_id: number;
      nro_sesion: number;
      phase: string;
      step_key: string;
      completed: boolean;
      completed_at: string | null;
    }[] = [];

    // Sessions map (osiId → OSISesion[]), built from the same resolution chain
    const sessionsByOsi = new Map<number, OSISesion[]>();

    for (const osi of osis) {
      const osiSesionRows = osiSesionByOsi.get(osi.id_osi);
      const osiStepsMap = stepsLookup.get(osi.id_osi) || new Map();
      const sessions = resolveSessions(osi, osiSesionRows, osiStepsMap);
      // Build OSISesion[] mirroring getOSISessions priority logic
      sessionsByOsi.set(osi.id_osi, toOSISessions(osi, osiSesionRows, osiStepsMap));

      // Collect missing step rows for batch seeding (replaces sequential ensureProcesoStepsExist calls)
      for (const session of sessions) {
        const existingSessionSteps = osiStepsMap.get(session.nro_sesion);
        const hasPlanificacion = existingSessionSteps?.["requisicion_enviada_admin"];
        if (!hasPlanificacion) {
          for (const key of getStepKeys("planificacion")) {
            seedRows.push({
              osi_id: osi.id_osi,
              nro_sesion: session.nro_sesion,
              phase: "planificacion",
              step_key: key,
              completed: false,
            });
          }
        }
        const hasEjecucion = existingSessionSteps?.["en_proceso"];
        if (!hasEjecucion) {
          for (const key of getStepKeys("ejecucion")) {
            seedRows.push({
              osi_id: osi.id_osi,
              nro_sesion: session.nro_sesion,
              phase: "ejecucion",
              step_key: key,
              completed: false,
            });
          }
        }
      }

      // Attachment steps (lista_asistencia, calificacion, material_fotografico) are strictly
      // per-session: each session requires its own supports uploaded from its session card.

      for (const session of sessions) {
        const nroSesion = session.nro_sesion;
        const sessionSteps = osiStepsMap.get(nroSesion) || new Map();

        // Guard clause: check if ANY post-service step is already completed
        let anyPostServiceCompleted = false;
        for (const [key, stepRec] of sessionSteps.entries()) {
          if (key !== "en_proceso" && stepRec.completed && isPostServiceOrSubsequentStep(key)) {
            anyPostServiceCompleted = true;
            break;
          }
        }

        // Auto-mark "elaboracion_certificados" when certificates exist for this session.
        // Because `certificados` stores `nro_osi` without `nro_sesion`, on multi-session OSIs
        // we require at least one certificate whose `fecha_emision` or `created_at` date is
        // on or after this session's date (executed or planned) so certificates issued for
        // Session 1 don't prematurely mark a later Session 2 as certified.
        const certList = certsByOsiId.get(osi.id_osi);
        if (certList && certList.length > 0) {
          const rawSesRow = osiSesionRows?.find((r) => r.nro_sesion === nroSesion);
          const sessionDateStr = (rawSesRow?.fecha_ejecutada || session.fecha || "").slice(0, 10);

          const matchingCerts =
            sessions.length > 1 && /^\d{4}-\d{2}-\d{2}$/.test(sessionDateStr)
              ? certList.filter((c) => {
                  const emisionDay = (c.fecha_emision || "").slice(0, 10);
                  const createdDay = (c.created_at || "").slice(0, 10);
                  return (
                    (emisionDay.length === 10 && emisionDay >= sessionDateStr) ||
                    (createdDay.length === 10 && createdDay >= sessionDateStr)
                  );
                })
              : certList;

          if (matchingCerts.length > 0) {
            let minCreatedAt = "";
            for (const c of matchingCerts) {
              if (c.created_at && (!minCreatedAt || c.created_at < minCreatedAt)) {
                minCreatedAt = c.created_at;
              }
            }

            const elabRec = sessionSteps.get("elaboracion_certificados");
            const isElabCompleted = !!elabRec?.completed;
            const currentCompletedAt = elabRec?.completed_at;
            const certCreatedAt = minCreatedAt;

            // Compare as instants: Postgres returns timestamptz with "+00:00" while
            // certificados.created_at comes back without a suffix, so a raw string
            // compare always differed and re-upserted this step on EVERY page load.
            const sameInstant = (a?: string | null, b?: string | null) => {
              if (!a || !b) return false;
              const toMs = (s: string) =>
                Date.parse(/[Zz]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
              return toMs(a) === toMs(b);
            };

            if (!isElabCompleted || (certCreatedAt && !sameInstant(currentCompletedAt, certCreatedAt))) {
              upserts.push({
                osi_id: osi.id_osi,
                nro_sesion: nroSesion,
                phase: "ejecucion",
                step_key: "elaboracion_certificados",
                completed: true,
                completed_at: certCreatedAt || todayStr,
              });

              const updatedRec: ProcesoStepRecord = {
                ...(elabRec || {
                  id: 0,
                  osi_id: osi.id_osi,
                  nro_sesion: nroSesion,
                  phase: "ejecucion",
                  step_key: "elaboracion_certificados",
                  completed: true,
                  completed_by: null,
                  notes: null,
                  step_metadata: null,
                }),
                completed: true,
                completed_at: certCreatedAt || todayStr,
              };
              sessionSteps.set("elaboracion_certificados", updatedRec);
              anyPostServiceCompleted = true;
            }
          }
        }

        const enProceso = sessionSteps.get("en_proceso");
        const isAlreadyCompleted = !!enProceso?.completed;

        // Auto-complete "en_proceso" ONLY as safety guard if a post-service step is completed
        // (proof that service was executed, e.g. attendance list or photo uploaded).
        // Date-based auto-advance is disabled; staff marks execution manually.
        // If this OSI has a single facilitator, do NOT auto-mark en_proceso for subsequent sessions (nroSesion > 1)
        // from propagated attachment steps — only when that specific session is executed.
        const shouldAutoAdvanceEnProceso =
          !isAlreadyCompleted &&
          anyPostServiceCompleted &&
          !(osiSingleFacilitador.has(osi.id_osi) && nroSesion > 1);

        if (shouldAutoAdvanceEnProceso) {
          upserts.push({
            osi_id: osi.id_osi,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: "en_proceso",
            completed: true,
            completed_at: enProceso?.completed_at || todayStr,
          });
        }
      }
    }

    // Compute which `en_proceso` steps need shell status sync (auto-advanced + self-healed).
    const enProcesoUpsertsByOsi = new Map<number, Array<{ nro_sesion: number; sessionDate: string | null }>>();
    for (const u of upserts) {
      if (u.step_key !== "en_proceso" || !u.completed) continue;
      const osi = osis.find((o) => o.id_osi === u.osi_id);
      if (!osi) continue;
      const sessions = sessionsByOsi.get(u.osi_id) || [];
      const session = sessions.find((s) => s.nro_sesion === u.nro_sesion);
      const sessionDate = session?.fecha ?? null;
      const list = enProcesoUpsertsByOsi.get(u.osi_id) || [];
      list.push({ nro_sesion: u.nro_sesion, sessionDate });
      enProcesoUpsertsByOsi.set(u.osi_id, list);
    }

    // Self-healing: also detect any session where en_proceso is already marked completed
    // in capacitacion_proceso_steps, but osi_sesion.fecha_ejecutada is still null.
    for (const osi of osis) {
      const osiStepsMap = stepsLookup.get(osi.id_osi);
      if (!osiStepsMap) continue;
      const rawSesionRows = osiSesionByOsi.get(osi.id_osi) || [];
      for (const sesRow of rawSesionRows) {
        if (!sesRow.fecha_ejecutada) {
          const stepRec = osiStepsMap.get(sesRow.nro_sesion)?.get("en_proceso");
          if (stepRec?.completed) {
            const list = enProcesoUpsertsByOsi.get(osi.id_osi) || [];
            if (!list.some((x) => x.nro_sesion === sesRow.nro_sesion)) {
              const effDate = resolveEffectiveSession({ osiSesion: sesRow }).fecha;
              list.push({ nro_sesion: sesRow.nro_sesion, sessionDate: effDate });
              enProcesoUpsertsByOsi.set(osi.id_osi, list);
            }
          }
        }
      }
    }

    // Persist seeded rows, auto-advanced steps, and shell status syncs AFTER sending the
    // response (`stepsByOsi` below is already constructed in memory from pre-upsert state
    // + `seedRows` + `upserts`, so awaiting DB writes here only added latency to reads).
    if (seedRows.length > 0 || upserts.length > 0 || enProcesoUpsertsByOsi.size > 0) {
      const persistWork = async () => {
        try {
          const bgAdmin = await createAdminClient();
          if (seedRows.length > 0) {
            const { error: seedError } = await bgAdmin
              .from("capacitacion_proceso_steps")
              .upsert(seedRows, { onConflict: "osi_id,nro_sesion,phase,step_key", ignoreDuplicates: true });
            if (seedError) {
              console.error("Error seeding proceso steps (batch):", JSON.stringify(seedError, null, 2));
            }
          }
          if (upserts.length > 0) {
            const { error: upsertError } = await bgAdmin
              .from("capacitacion_proceso_steps")
              .upsert(upserts, { onConflict: "osi_id,nro_sesion,phase,step_key" });
            if (upsertError) {
              console.error("Error auto-advancing ejecucion steps:", JSON.stringify(upsertError, null, 2));
            }
          }
          const syncPromises: Promise<void>[] = [];
          for (const [osiId, sessions] of enProcesoUpsertsByOsi) {
            for (const { nro_sesion, sessionDate } of sessions) {
              syncPromises.push(
                syncOsiEjecutadoToShell(osiId, nro_sesion, true, sessionDate).catch((err) =>
                  console.error("[autoAdvanceEjecucionSteps] syncOsiEjecutadoToShell failed:", err),
                ),
              );
            }
          }
          if (syncPromises.length > 0) {
            await Promise.all(syncPromises);
          }
        } catch (bgErr) {
          console.error("[autoAdvanceEjecucionSteps] Background persist error:", bgErr);
        }
      };

      try {
        after(persistWork);
      } catch {
        // Fallback if invoked outside a Next.js request context (e.g. scripts/tests)
        await persistWork();
      }
    }

    // Build the returned steps map from the existing stepsLookup + applied upserts
    // (no re-fetch needed — we already have the pre-upsert state and know exactly what
    // we upserted). Overlay upserts onto stepsLookup in memory.
    for (const u of upserts) {
      let osiMap = stepsLookup.get(u.osi_id);
      if (!osiMap) {
        osiMap = new Map();
        stepsLookup.set(u.osi_id, osiMap);
      }
      let sessionMap = osiMap.get(u.nro_sesion);
      if (!sessionMap) {
        sessionMap = new Map();
        osiMap.set(u.nro_sesion, sessionMap);
      }
      const prev = sessionMap.get(u.step_key);
      sessionMap.set(u.step_key, {
        id: prev?.id ?? 0,
        osi_id: u.osi_id,
        nro_sesion: u.nro_sesion,
        phase: u.phase,
        step_key: u.step_key,
        completed: u.completed,
        completed_at: u.completed_at,
        completed_by: prev?.completed_by ?? null,
        notes: prev?.notes ?? null,
        step_metadata: {
          ...((prev?.step_metadata as Record<string, unknown> | null) || {}),
          unmarked_by_user: false,
          is_rescheduled: false,
        },
      });
    }
    // Also overlay seeded rows (id: 0 placeholders) so the return map includes them
    for (const s of seedRows) {
      let osiMap = stepsLookup.get(s.osi_id);
      if (!osiMap) {
        osiMap = new Map();
        stepsLookup.set(s.osi_id, osiMap);
      }
      let sessionMap = osiMap.get(s.nro_sesion);
      if (!sessionMap) {
        sessionMap = new Map();
        osiMap.set(s.nro_sesion, sessionMap);
      }
      if (!sessionMap.has(s.step_key)) {
        sessionMap.set(s.step_key, {
          id: 0,
          osi_id: s.osi_id,
          nro_sesion: s.nro_sesion,
          phase: s.phase,
          step_key: s.step_key,
          completed: false,
          completed_at: null,
          completed_by: null,
          notes: null,
        });
      }
    }

    // Build the returned steps map reflecting post-upsert state:
    // for each OSI/session, seed all step keys as incomplete defaults, overlay existing
    // DB rows (real ids + state), then overlay auto-advanced upserts.
    const stepsByOsi = new Map<number, Map<number, Record<string, ProcesoStepRecord>>>();

    for (const osi of osis) {
      const osiId = osi.id_osi;
      const osiMap = new Map<number, Record<string, ProcesoStepRecord>>();
      const existingOsiMap = stepsLookup.get(osiId);
      const sessions = resolveSessions(osi, osiSesionByOsi.get(osiId));

      for (const session of sessions) {
        const nroSesion = session.nro_sesion;
        const sessionRec: Record<string, ProcesoStepRecord> = {};

        // Seed all step keys as incomplete defaults (id: 0 placeholder)
        for (const key of getStepKeys("planificacion")) {
          sessionRec[key] = {
            id: 0,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "planificacion",
            step_key: key,
            completed: false,
            completed_at: null,
            completed_by: null,
            notes: null,
          };
        }
        for (const key of getStepKeys("ejecucion")) {
          sessionRec[key] = {
            id: 0,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: key,
            completed: false,
            completed_at: null,
            completed_by: null,
            notes: null,
          };
        }

        // Overlay existing DB rows (real ids + state) — this now includes
        // upserted rows since we overlaid them onto stepsLookup in memory above.
        const existingSession = existingOsiMap?.get(nroSesion);
        if (existingSession) {
          for (const [stepKey, record] of existingSession.entries()) {
            sessionRec[stepKey] = record;
          }
        }
        osiMap.set(nroSesion, sessionRec);
      }

      stepsByOsi.set(osiId, osiMap);
    }

    return { stepsByOsi, sessionsByOsi };
  } catch (err) {
    console.error("Unexpected error in autoAdvanceEjecucionSteps:", err);
    return emptyResult;
  }
}

// ─── Consolidated Page Data for Seguimiento ─────────────────────────────────

export interface SeguimientoPageData {
  osis: OSIManagement[];
  totalCount: number;
  stepsPlain: Record<string, Record<string, Record<string, ProcesoStepRecord>>>;
  sessionsPlain: Record<string, OSISesion[]>;
}

function serializeAutoAdvanceResult(autoResult: AutoAdvanceResult): {
  stepsPlain: Record<string, Record<string, Record<string, ProcesoStepRecord>>>;
  sessionsPlain: Record<string, OSISesion[]>;
} {
  const stepsPlain: Record<string, Record<string, Record<string, ProcesoStepRecord>>> = {};
  for (const [osiId, sessionMap] of autoResult.stepsByOsi.entries()) {
    const sessionObj: Record<string, Record<string, ProcesoStepRecord>> = {};
    for (const [nroSesion, steps] of sessionMap.entries()) {
      sessionObj[String(nroSesion)] = steps;
    }
    stepsPlain[String(osiId)] = sessionObj;
  }

  const sessionsPlain: Record<string, OSISesion[]> = {};
  for (const [osiId, sessions] of autoResult.sessionsByOsi.entries()) {
    sessionsPlain[String(osiId)] = sessions;
  }

  return { stepsPlain, sessionsPlain };
}

// --- Server-side memory cache for default initial page load ---
let _seguimientoDefaultCache: { data: SeguimientoPageData; expiresAt: number } | null = null;
let _rescheduledOsiIdsCache: { data: number[]; expiresAt: number } | null = null;
let _noEjecutadasOsiIdsCache: { data: number[]; expiresAt: number } | null = null;

export async function clearSeguimientoServerCache(): Promise<void> {
  _seguimientoDefaultCache = null;
  _rescheduledOsiIdsCache = null;
  _noEjecutadasOsiIdsCache = null;
}

/**
 * Proactively auto-advances any active OSIs with unexecuted sessions whose date is today or past.
 * Ensures OSIs on pages 2+ stay up to date without requiring manual pagination.
 */
export async function autoAdvanceAllPendingPastSessions(): Promise<void> {
  // Calendar auto-advance has been disabled in favor of manual execution confirmation by staff.
  return;
}

/**
 * Consolidated server action that fetches OSIs for management AND runs autoAdvanceEjecucionSteps
 * in a single server-side operation, eliminating the client-side waterfall.
 */
export async function getSeguimientoPageData(
  filters: OSIFilters = {},
  page = 1,
  limit = 10,
): Promise<SeguimientoPageData> {
  const isDefaultQuery =
    page === 1 &&
    limit === 10 &&
    (!filters || Object.keys(filters).length === 0 || Object.values(filters).every((v) => v === undefined || v === ""));

  if (isDefaultQuery && _seguimientoDefaultCache && Date.now() < _seguimientoDefaultCache.expiresAt) {
    return _seguimientoDefaultCache.data;
  }

  // On default page load, proactively auto-advance any pending past sessions across all OSIs
  // in the background after sending the response so initial/reset loads never block on it.
  if (isDefaultQuery) {
    const runGlobalAdvance = () =>
      autoAdvanceAllPendingPastSessions().catch((err) =>
        console.error("[getSeguimientoPageData] autoAdvanceAllPendingPastSessions error:", err),
      );
    try {
      after(runGlobalAdvance);
    } catch {
      void runGlobalAdvance();
    }
  }

  const result = await getOSIsForManagement(filters, page, limit, {
    includeSeguimientoPrefetch: true,
  });
  const osis = (result.osis || []) as OSIManagement[];

  if (osis.length === 0) {
    return {
      osis: [],
      totalCount: result.totalCount || 0,
      stepsPlain: {},
      sessionsPlain: {},
    };
  }

  const autoResult = await autoAdvanceEjecucionSteps(
    osis.map((o) => ({
      id_osi: o.id_osi,
      nro_osi: o.nro_osi,
      fecha_inicio_real: o.fecha_inicio_real ?? null,
      desglose_recursos_sesiones: o.desglose_recursos_sesiones ?? null,
      sesiones_programadas: o.sesiones_programadas ?? null,
      sesiones_ejecucion: o.sesiones_ejecucion ?? null,
      sesiones_solped: o.sesiones_solped ?? null,
    })),
    result.seguimientoPrefetch,
  );

  const { stepsPlain, sessionsPlain } = serializeAutoAdvanceResult(autoResult);

  const pageData: SeguimientoPageData = {
    osis,
    totalCount: result.totalCount,
    stepsPlain,
    sessionsPlain,
  };

  if (isDefaultQuery) {
    _seguimientoDefaultCache = {
      data: pageData,
      expiresAt: Date.now() + 30_000,
    };
  }

  return pageData;
}

// ─── Lista Asistencia ────────────────────────────────────────────────────────

/**
 * Fetch lista-asistencia info for an OSI (per-OSI, not per-session):
 *   - attachment_received flag from facilitador_osi_assignments
 *   - uploaded files from ejecucion_osi_asistencia (with public URLs)
 */
export async function getListaAsistenciaInfo(
  osiId: number,
  category?: string,
  nroSesion?: number,
): Promise<ListaAsistenciaInfo> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { attachment_received: false, attachment_received_at: null, attachments: [] };
  }

  try {
    const admin = await createAdminClient();

    // Find the assignment for this session (or the all-sessions fallback)
    let assignmentQuery = admin
      .from("facilitador_osi_assignments")
      .select("attachment_received, attachment_received_at, nro_sesion")
      .eq("osi_id", osiId)
      .eq("is_active", true);

    if (nroSesion != null) {
      assignmentQuery = assignmentQuery.eq("nro_sesion", nroSesion);
    }

    // Use limit(1) + take first to avoid maybeSingle() error when multiple rows exist
    const { data: assignmentRows } = await assignmentQuery.limit(1);
    const assignment = assignmentRows?.[0];

    // If no session-specific assignment, try the all-sessions (NULL) one
    let assignmentData = assignment;
    if (!assignmentData && nroSesion != null) {
      const { data: fallback } = await admin
        .from("facilitador_osi_assignments")
        .select("attachment_received, attachment_received_at, nro_sesion")
        .eq("osi_id", osiId)
        .eq("is_active", true)
        .is("nro_sesion", null)
        .maybeSingle();
      assignmentData = fallback ?? undefined;
    }

    let filesQuery = admin
      .from("ejecucion_osi_asistencia")
      .select("*")
      .eq("osi_id", osiId);

    if (category) {
      filesQuery = filesQuery.eq("category", category);
    }

    if (nroSesion != null) {
      // Include rows explicitly tagged for this session; for session 1 also include legacy NULL rows
      if (nroSesion === 1) {
        filesQuery = filesQuery.or(`nro_sesion.eq.${nroSesion},nro_sesion.is.null`);
      } else {
        filesQuery = filesQuery.eq("nro_sesion", nroSesion);
      }
    }

    const { data: files, error: filesError } = await filesQuery.order("created_at", { ascending: false });

    if (filesError) {
      console.error("Error fetching asistencia files:", filesError);
    }

    const attachments: OSIAttachment[] = ((files || []) as Array<{
      id: string;
      osi_id: number | null;
      facilitador_id: number | null;
      storage_path: string;
      file_name: string;
      file_type: string;
      file_size: number | null;
      created_at: string | null;
      updated_at: string | null;
    }>).map((att) => {
      const { data: { publicUrl } } = admin
        .storage
        .from("facilitador-uploads")
        .getPublicUrl(att.storage_path);
      return { ...att, publicUrl } as OSIAttachment;
    });

    return {
      attachment_received: !!assignmentData?.attachment_received,
      attachment_received_at: assignmentData?.attachment_received_at ?? null,
      attachments,
    };
  } catch (err) {
    console.error("Unexpected error in getListaAsistenciaInfo:", err);
    return { attachment_received: false, attachment_received_at: null, attachments: [] };
  }
}

/**
 * Toggle the attachment_received flag on facilitador_osi_assignments (per-OSI).
 * Mirrors the shell's toggleOSIAttachmentReceived action.
 */
export async function toggleAttachmentReceived(
  osiId: number,
  nroSesion?: number | null,
): Promise<{ success: boolean; attachment_received?: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }

  try {
    const admin = await createAdminClient();
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id ?? null;

    // Find the active assignment for this OSI (and optionally a specific session)
    let findQuery = admin
      .from("facilitador_osi_assignments")
      .select("id, facilitador_id, attachment_received, nro_sesion, assigned_by, source")
      .eq("osi_id", osiId)
      .eq("is_active", true);

    if (nroSesion != null) {
      // Try session-specific first, then fall back to all-sessions (NULL)
      findQuery = findQuery.eq("nro_sesion", nroSesion);
    }

    const { data: assignments, error: findError } = await findQuery.order("nro_sesion", { ascending: true, nullsFirst: false }).limit(1);

    let assignment = assignments?.[0];

    // If no session-specific assignment found, try the all-sessions (NULL) one
    if (!assignment && nroSesion != null) {
      const { data: fallback } = await admin
        .from("facilitador_osi_assignments")
        .select("id, facilitador_id, attachment_received, nro_sesion, assigned_by, source")
        .eq("osi_id", osiId)
        .eq("is_active", true)
        .is("nro_sesion", null)
        .maybeSingle();
      assignment = fallback ?? undefined;
    }

    if (findError) {
      console.error("Error finding assignment for attachment toggle:", findError);
      return { success: false, error: "Error al buscar la asignación" };
    }

    if (!assignment) {
      return { success: false, error: "No hay facilitador asignado a esta OSI" };
    }

    // If toggling a specific session on a multi-session OSI whose assignment is still
    // all-sessions (nro_sesion === null), split into per-session rows so only nroSesion
    // is marked received and other sessions remain unaffected.
    if (nroSesion != null && assignment.nro_sesion === null) {
      const [{ data: osiSesRows }, { data: osiRow }] = await Promise.all([
        admin.from("osi_sesion").select("nro_sesion").eq("id_osi", osiId),
        admin
          .from("v_osi_formato_completo")
          .select("sesiones_programadas, sesiones_solped")
          .eq("id_osi", osiId)
          .maybeSingle(),
      ]);
      const totalSessionCount = Math.max(
        osiSesRows?.length || 0,
        osiRow?.sesiones_solped || 0,
        Array.isArray(osiRow?.sesiones_programadas) ? osiRow.sesiones_programadas.length : 0,
        1,
      );

      if (totalSessionCount > 1) {
        const currentlyReceived = !!assignment.attachment_received;
        const newReceived = !currentlyReceived;
        const nowIso = new Date().toISOString();

        const { error: splitUpdateErr } = await admin
          .from("facilitador_osi_assignments")
          .update({
            nro_sesion: nroSesion,
            attachment_received: newReceived,
            attachment_received_at: newReceived ? nowIso : null,
            attachment_received_by: newReceived ? userId : null,
            updated_at: nowIso,
          })
          .eq("id", assignment.id);

        if (splitUpdateErr) {
          console.error("Error splitting assignment on toggleAttachmentReceived:", splitUpdateErr);
          return { success: false, error: "Error al actualizar el estado" };
        }

        const otherRows = [];
        for (let s = 1; s <= totalSessionCount; s++) {
          if (s !== nroSesion) {
            otherRows.push({
              osi_id: osiId,
              facilitador_id: assignment.facilitador_id,
              nro_sesion: s,
              is_active: true,
              attachment_received: currentlyReceived,
              attachment_received_at: currentlyReceived ? nowIso : null,
              attachment_received_by: currentlyReceived ? userId : null,
              assigned_by: assignment.assigned_by,
              source: assignment.source || "direct",
            });
          }
        }

        if (otherRows.length > 0) {
          const { error: splitInsertErr } = await admin
            .from("facilitador_osi_assignments")
            .insert(otherRows);
          if (splitInsertErr) {
            console.error("Error inserting sibling session rows on toggleAttachmentReceived:", splitInsertErr);
          }
        }

        return { success: true, attachment_received: newReceived };
      }
    }

    const currentlyReceived = !!assignment.attachment_received;
    const newReceived = !currentlyReceived;

    const { error: updateError } = await admin
      .from("facilitador_osi_assignments")
      .update({
        attachment_received: newReceived,
        attachment_received_at: newReceived ? new Date().toISOString() : null,
        attachment_received_by: newReceived ? userId : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", assignment.id);

    if (updateError) {
      console.error("Error toggling attachment_received:", updateError);
      return { success: false, error: "Error al actualizar el estado" };
    }

    return { success: true, attachment_received: newReceived };
  } catch (err) {
    console.error("Unexpected error in toggleAttachmentReceived:", err);
    return { success: false, error: "Error inesperado" };
  }
}

// ─── Unified (both phases) ───────────────────────────────────────────────────

/**
 * Batch fetch step completion records for multiple OSIs across BOTH phases.
 * Returns a nested map: osiId → nroSesion → stepKey → record.
 */
export async function getAllProcesoStepsBatch(
  osiIds: number[],
): Promise<Map<number, Map<number, Record<string, ProcesoStepRecord>>>> {
  const result = new Map<number, Map<number, Record<string, ProcesoStepRecord>>>();
  if (!osiIds.length) return result;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("capacitacion_proceso_steps")
      .select("*")
      .in("osi_id", osiIds);

    if (error) {
      console.error("Error fetching all proceso steps:", error);
      return result;
    }

    for (const row of (data || []) as ProcesoStepRecord[]) {
      let osiMap = result.get(row.osi_id);
      if (!osiMap) {
        osiMap = new Map();
        result.set(row.osi_id, osiMap);
      }
      let sessionMap = osiMap.get(row.nro_sesion);
      if (!sessionMap) {
        sessionMap = {};
        osiMap.set(row.nro_sesion, sessionMap);
      }
      sessionMap[row.step_key] = row;
    }
    return result;
  } catch (err) {
    console.error("Unexpected error in getAllProcesoStepsBatch:", err);
    return result;
  }
}

/**
 * Ensure all step rows (both phases) exist for an OSI/session.
 */
export async function ensureAllProcesoStepsExist(
  osiId: number,
  nroSesion: number = 1,
): Promise<void> {
  await ensureProcesoStepsExist(osiId, "planificacion", nroSesion);
  await ensureProcesoStepsExist(osiId, "ejecucion", nroSesion);
}

/**
 * Toggle a step's completion state, auto-detecting the phase from the step key.
 */
export async function toggleUnifiedStep(
  osiId: number,
  stepKey: string,
  nroSesion: number = 1,
  notes?: string,
  metadata?: Record<string, unknown>,
): Promise<{ success: boolean; completed?: boolean; autoCompletedEnProceso?: boolean; error?: string }> {
  const phase = getPhaseForStep(stepKey);
  if (!phase) {
    return { success: false, error: "Paso no reconocido" };
  }
  if (isAutoStepUnified(stepKey)) {
    return { success: false, error: "Este paso es automático y no puede ser modificado manualmente" };
  }
  return toggleProcesoStep(osiId, phase, stepKey, nroSesion, notes, metadata);
}

/**
 * Explicitly mark "en_proceso" (En proceso / Ejecutado) step as completed.
 * Accepts an optional execution date string (YYYY-MM-DD) or null.
 * Clears any prior reschedule flag and unmark metadata, syncs with shell as EJECUTADO,
 * logs an audit note in capacitacion_osi_notas, and clears cache.
 */
export async function markEnProcesoStep({
  osiId,
  nroSesion = 1,
  executionDate = null,
  salon = null,
}: {
  osiId: number;
  nroSesion?: number;
  executionDate?: string | null;
  salon?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const userId = user?.id ?? null;
    const now = new Date().toISOString();

    await ensureProcesoStepsExist(osiId, "ejecucion", nroSesion);

    const { data: existing } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, step_metadata")
      .eq("osi_id", osiId)
      .eq("phase", "ejecucion")
      .eq("nro_sesion", nroSesion)
      .eq("step_key", "en_proceso")
      .maybeSingle();

    const currentMeta = (existing?.step_metadata as Record<string, unknown> | null) || {};
    const cleanDate = executionDate?.trim() || null;
    const cleanSalon =
      salon !== undefined
        ? salon?.trim() || null
        : (currentMeta.salon as string | undefined) || null;
    const completedAt = cleanDate ? `${cleanDate}T12:00:00.000Z` : now;

    const updatedMeta: Record<string, unknown> = {
      ...currentMeta,
      unmarked_by_user: false,
      is_rescheduled: false,
      unmark_reason: null,
      fecha_ejecutada: cleanDate,
      marked_at: now,
      salon: cleanSalon,
    };

    const { error: updateError } = await supabase
      .from("capacitacion_proceso_steps")
      .upsert(
        {
          osi_id: osiId,
          nro_sesion: nroSesion,
          phase: "ejecucion",
          step_key: "en_proceso",
          completed: true,
          completed_at: completedAt,
          completed_by: userId,
          notes: cleanDate ? `Ejecutado: ${cleanDate}` : null,
          step_metadata: updatedMeta,
        },
        { onConflict: "osi_id,nro_sesion,phase,step_key" },
      );

    if (updateError) {
      console.error("[markEnProcesoStep] updateError:", updateError);
      return { success: false, error: "Error al marcar el paso como ejecutado" };
    }

    // Sync to shell status as EJECUTADO (12) with explicit execution date if provided
    await syncOsiEjecutadoToShell(osiId, nroSesion, true, cleanDate).catch((err) =>
      console.error("[markEnProcesoStep] syncOsiEjecutadoToShell failed:", err),
    );

    // Audit note in capacitacion_osi_notas
    let noteText = cleanDate
      ? `[Marcado como Ejecutado - Sesión ${nroSesion}] Fecha de ejecución: ${cleanDate}`
      : `[Marcado como Ejecutado - Sesión ${nroSesion}]`;
    if (cleanSalon) {
      noteText += ` | Salón SHA: ${cleanSalon}`;
    }
    await addOsiNota(osiId, noteText).catch((err) =>
      console.error("[markEnProcesoStep] addOsiNota failed:", err),
    );

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[markEnProcesoStep] unexpected error:", err);
    return { success: false, error: "Error inesperado al marcar el paso" };
  }
}

/**
 * Update or assign the salon used for a training session in SHA facilities.
 * Allows fixing human errors later.
 */
export async function updateOsiSalon({
  osiId,
  nroSesion = 1,
  salon,
}: {
  osiId: number;
  nroSesion?: number;
  salon: string | null;
}): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }

  try {
    const supabase = await createClient();

    await ensureProcesoStepsExist(osiId, "ejecucion", nroSesion);

    const { data: existing } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, step_metadata, completed")
      .eq("osi_id", osiId)
      .eq("phase", "ejecucion")
      .eq("nro_sesion", nroSesion)
      .eq("step_key", "en_proceso")
      .maybeSingle();

    if (!existing) {
      return { success: false, error: "No se encontró el registro de paso de ejecución" };
    }

    const currentMeta = (existing.step_metadata as Record<string, unknown> | null) || {};
    const cleanSalon = salon?.trim() || null;
    const updatedMeta: Record<string, unknown> = {
      ...currentMeta,
      salon: cleanSalon,
      salon_updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase
      .from("capacitacion_proceso_steps")
      .update({ step_metadata: updatedMeta })
      .eq("id", existing.id);

    if (updateError) {
      console.error("[updateOsiSalon] updateError:", updateError);
      return { success: false, error: "Error al actualizar el salón" };
    }

    const noteText = cleanSalon
      ? `[Salón SHA actualizado - Sesión ${nroSesion}] Salón asignado: ${cleanSalon}`
      : `[Salón SHA removido - Sesión ${nroSesion}]`;
    await addOsiNota(osiId, noteText).catch(() => {});

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[updateOsiSalon] unexpected error:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error inesperado al actualizar el salón",
    };
  }
}

/**
 * Update the execution date for a session that has been executed.
 * Updates capacitacion_proceso_steps, syncs to shell as EJECUTADO with the new date,
 * and logs an audit note in capacitacion_osi_notas.
 */
export async function updateExecutionDateStep({
  osiId,
  nroSesion = 1,
  executionDate,
}: {
  osiId: number;
  nroSesion?: number;
  executionDate: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }
  const cleanDate = executionDate?.trim();
  if (!cleanDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { success: false, error: "Fecha inválida (debe tener formato AAAA-MM-DD)" };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const userId = user?.id ?? null;
    const now = new Date().toISOString();
    const completedAt = `${cleanDate}T12:00:00.000Z`;

    await ensureProcesoStepsExist(osiId, "ejecucion", nroSesion);

    const { data: existing } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, step_metadata, completed")
      .eq("osi_id", osiId)
      .eq("phase", "ejecucion")
      .eq("nro_sesion", nroSesion)
      .eq("step_key", "en_proceso")
      .maybeSingle();

    const currentMeta = (existing?.step_metadata as Record<string, unknown> | null) || {};

    const updatedMeta: Record<string, unknown> = {
      ...currentMeta,
      unmarked_by_user: false,
      is_rescheduled: false,
      unmark_reason: null,
      fecha_ejecutada: cleanDate,
      marked_at: now,
    };

    const { error: updateError } = await supabase
      .from("capacitacion_proceso_steps")
      .upsert(
        {
          osi_id: osiId,
          nro_sesion: nroSesion,
          phase: "ejecucion",
          step_key: "en_proceso",
          completed: true,
          completed_at: completedAt,
          completed_by: userId,
          notes: `Ejecutado: ${cleanDate}`,
          step_metadata: updatedMeta,
        },
        { onConflict: "osi_id,nro_sesion,phase,step_key" },
      );

    if (updateError) {
      console.error("[updateExecutionDateStep] updateError:", updateError);
      return { success: false, error: "Error al actualizar la fecha de ejecución" };
    }

    // Sync to shell status as EJECUTADO (12) with the new execution date
    await syncOsiEjecutadoToShell(osiId, nroSesion, true, cleanDate).catch((err) =>
      console.error("[updateExecutionDateStep] syncOsiEjecutadoToShell failed:", err),
    );

    // Audit note in capacitacion_osi_notas
    const noteText = `[Fecha de Ejecución Modificada - Sesión ${nroSesion}] Fecha ajustada a: ${cleanDate}`;
    await addOsiNota(osiId, noteText).catch((err) =>
      console.error("[updateExecutionDateStep] addOsiNota failed:", err),
    );

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[updateExecutionDateStep] unexpected error:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error inesperado al actualizar la fecha de ejecución",
    };
  }
}

/**
 * Unmark "en_proceso" step with an obligatory reason/justification and optional rescheduled flag.
 * Registers an audit note in capacitacion_osi_notas and syncs to shell as NO_EJECUTADA.
 */
export async function unmarkEnProcesoStep({
  osiId,
  nroSesion,
  reason,
  isRescheduled = false,
  newDate = null,
}: {
  osiId: number;
  nroSesion: number;
  reason: string;
  isRescheduled?: boolean;
  newDate?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }
  const trimmedReason = (reason || "").trim();
  if (!trimmedReason) {
    return { success: false, error: "Debe ingresar el motivo del desmarcado" };
  }

  const cleanNewDate = isRescheduled && newDate?.trim() ? newDate.trim() : null;

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id ?? null;
    const now = new Date().toISOString();

    // Ensure step rows exist
    await ensureProcesoStepsExist(osiId, "ejecucion", nroSesion);

    // Note: Do NOT overwrite osi_sesion.fecha with cleanNewDate to maintain
    // historical auditability and planned vs actual SLA metrics. The rescheduled
    // date is tracked in step_metadata.new_date and capacitacion_osi_notas.

    // Get current record to preserve other metadata if present
    const { data: existing } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, step_metadata")
      .eq("osi_id", osiId)
      .eq("phase", "ejecucion")
      .eq("nro_sesion", nroSesion)
      .eq("step_key", "en_proceso")
      .maybeSingle();

    const currentMeta = (existing?.step_metadata as Record<string, unknown> | null) || {};
    const updatedMeta = {
      ...currentMeta,
      unmarked_by_user: true,
      unmark_reason: trimmedReason,
      unmarked_at: now,
      unmarked_by: userId,
      is_rescheduled: !!isRescheduled,
      new_date: cleanNewDate,
      date_confirmed: !!cleanNewDate,
    };

    const { error: updateError } = await supabase
      .from("capacitacion_proceso_steps")
      .upsert(
        {
          osi_id: osiId,
          nro_sesion: nroSesion,
          phase: "ejecucion",
          step_key: "en_proceso",
          completed: false,
          completed_at: null,
          completed_by: null,
          notes: trimmedReason,
          step_metadata: updatedMeta,
        },
        { onConflict: "osi_id,nro_sesion,phase,step_key" },
      );

    if (updateError) {
      console.error("[unmarkEnProcesoStep] updateError:", updateError);
      return { success: false, error: "Error al desmarcar el paso" };
    }

    // Sync to shell status as REAGENDADO (46) or NO_EJECUTADA (39)
    await syncOsiEjecutadoToShell(osiId, nroSesion, false, cleanNewDate, isRescheduled).catch((err) =>
      console.error("[unmarkEnProcesoStep] syncOsiEjecutadoToShell failed:", err),
    );

    // Add audit note to capacitacion_osi_notas
    const noteText = isRescheduled
      ? `[Desmarcado En proceso/Ejecutado - Sesión ${nroSesion}] Motivo: ${trimmedReason}. Re-agendado${
          cleanNewDate ? ` para el: ${cleanNewDate}` : " (Fecha por confirmar)"
        }`
      : `[Servicio No ejecutado - Sesión ${nroSesion}] Motivo: ${trimmedReason}`;
    await addOsiNota(osiId, noteText).catch((err) =>
      console.error("[unmarkEnProcesoStep] addOsiNota failed:", err),
    );

    // Forward comment to centralized Comments feature (comentarios_contexto + vinculos)
    const commentBody = isRescheduled
      ? `📅 [Servicio Re-agendado - Sesión ${nroSesion}] Motivo: ${trimmedReason}.${
          cleanNewDate ? ` Nueva fecha: ${cleanNewDate}` : " (Fecha por confirmar)"
        }`
      : `🚫 [Servicio No Ejecutado - Sesión ${nroSesion}] Motivo: ${trimmedReason}`;
    await createOsiComment({
      osiId,
      contenido: commentBody,
      userId,
    }).catch((err) =>
      console.error("[unmarkEnProcesoStep] createOsiComment failed:", err),
    );

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[unmarkEnProcesoStep] unexpected error:", err);
    return { success: false, error: "Error inesperado al desmarcar el paso" };
  }
}

/**
 * Restore an OSI that was rescheduled back to Activos (clears is_rescheduled).
 */
export async function restoreRescheduledToActivos(
  osiId: number,
  nroSesion?: number,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let query = supabase
      .from("capacitacion_proceso_steps")
      .select("id, nro_sesion, step_metadata")
      .eq("osi_id", osiId)
      .eq("phase", "ejecucion")
      .eq("step_key", "en_proceso");

    if (nroSesion !== undefined) {
      query = query.eq("nro_sesion", nroSesion);
    }

    const { data: rows, error } = await query;
    if (error || !rows || rows.length === 0) {
      return { success: false, error: "No se encontró el registro" };
    }

    for (const row of rows) {
      const meta = (row.step_metadata as Record<string, unknown> | null) || {};
      const updatedMeta = {
        ...meta,
        is_rescheduled: false,
        unmarked_by_user: false,
        restored_at: new Date().toISOString(),
        fecha_ejecutada: null,
        marked_at: null,
        confirmed_from_today_banner: false,
        unmark_reason: null,
        new_date: null,
        date_confirmed: false,
      };
      await supabase
        .from("capacitacion_proceso_steps")
        .update({
          completed: false,
          completed_at: null,
          completed_by: null,
          notes: null,
          step_metadata: updatedMeta,
        })
        .eq("id", row.id);
    }

    // Sync session and OSI-level status in shell back to PENDIENTE (10)
    const admin = await createAdminClient();
    for (const row of rows) {
      const session = await resolveOsiSesion(admin, osiId, row.nro_sesion);
      if (session) {
        // Clear session execution date so it reverts cleanly to pending
        await admin
          .from("osi_sesion")
          .update({
            fecha_ejecutada: null,
            ejecutada_en_fecha_planificada: null,
          })
          .eq("id", session.id);

        const prevStatusId = await getPreviousSessionStatus(admin, session.id);
        await admin.from("historial_cambios_estado").insert({
          tabla_afectada: "osi_sesion",
          id_registro: session.id,
          id_estatus_anterior: prevStatusId,
          id_estatus_nuevo: OSI_ESTATUS.PENDIENTE,
          fecha_cambio: new Date().toISOString(),
          id_usuario_cambio: null,
        });
      }
    }
    await recalcOsiEstatusFromSteps(admin, osiId).catch((err) =>
      console.error("[restoreRescheduledToActivos] recalcOsiEstatusFromSteps failed:", err),
    );

    // Add note to capacitacion_osi_notas
    const noteText = nroSesion
      ? `[Servicio reactivado - Sesión ${nroSesion}] La OSI ha sido retornada a la pestaña de Activos.`
      : `[Servicio reactivado] La OSI ha sido retornada a la pestaña de Activos.`;
    await addOsiNota(osiId, noteText).catch((err) =>
      console.error("[restoreRescheduledToActivos] addOsiNota failed:", err),
    );

    // Forward comment to centralized Comments feature
    await createOsiComment({
      osiId,
      contenido: `🔄 ${noteText}`,
      userId: user?.id ?? null,
    }).catch((err) =>
      console.error("[restoreRescheduledToActivos] createOsiComment failed:", err),
    );

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[restoreRescheduledToActivos] unexpected error:", err);
    return { success: false, error: "Error inesperado" };
  }
}

/**
 * Fetch list of distinct osi_ids that have any session marked as rescheduled and not yet completed.
 */
export async function getRescheduledOsiIds(): Promise<number[]> {
  if (_rescheduledOsiIdsCache && Date.now() < _rescheduledOsiIdsCache.expiresAt) {
    return _rescheduledOsiIdsCache.data;
  }

  try {
    const admin = await createAdminClient();
    const { data, error } = await admin
      .from("capacitacion_proceso_steps")
      .select("osi_id, step_metadata")
      .eq("step_key", "en_proceso")
      .eq("completed", false);

    if (error || !data) return [];

    const ids = new Set<number>();
    for (const row of data) {
      const meta = row.step_metadata as Record<string, unknown> | null;
      if (meta?.is_rescheduled === true || meta?.is_rescheduled === "true") {
        ids.add(row.osi_id);
      }
    }
    const result = Array.from(ids);
    _rescheduledOsiIdsCache = {
      data: result,
      expiresAt: Date.now() + 30_000,
    };
    return result;
  } catch (err) {
    console.error("Error fetching rescheduled OSI ids:", err);
    return [];
  }
}

/**
 * Fetch list of distinct osi_ids that have any session marked as 'No ejecutado' (unmarked by user, not rescheduled) and not completed.
 */
export async function getNoEjecutadasOsiIds(): Promise<number[]> {
  if (_noEjecutadasOsiIdsCache && Date.now() < _noEjecutadasOsiIdsCache.expiresAt) {
    return _noEjecutadasOsiIdsCache.data;
  }

  try {
    const admin = await createAdminClient();
    const { data, error } = await admin
      .from("capacitacion_proceso_steps")
      .select("osi_id, step_metadata")
      .eq("step_key", "en_proceso")
      .eq("completed", false);

    if (error || !data) return [];

    const ids = new Set<number>();
    for (const row of data) {
      const meta = row.step_metadata as Record<string, unknown> | null;
      if (
        (meta?.unmarked_by_user === true || meta?.unmarked_by_user === "true") &&
        meta?.is_rescheduled !== true &&
        meta?.is_rescheduled !== "true"
      ) {
        ids.add(row.osi_id);
      }
    }
    const result = Array.from(ids);
    _noEjecutadasOsiIdsCache = {
      data: result,
      expiresAt: Date.now() + 30_000,
    };
    return result;
  } catch (err) {
    console.error("Error fetching no ejecutadas OSI ids:", err);
    return [];
  }
}

// ─── Auto-mark from requisicion externa creation ─────────────────────────────

/**
 * Idempotently mark the `requisicion_enviada_admin` planificacion step as
 * completed for the given OSI sessions. Called when an externa requisicion is
 * created — the selected sessions get the first planificacion step auto-marked
 * in the seguimiento-servicios workflow.
 *
 * Best-effort: errors are logged and never thrown, so a failure here won't
 * block requisicion creation.
 *
 * @param sessions Array of { osiId, nroSesion } pairs identifying which
 *                 OSI sessions to mark. Only the specified sessions are
 *                 marked (not all sessions of the OSI).
 */
export async function markRequisicionEnviadaAdminForSessions(
  sessions: { osiId: number; nroSesion: number }[],
): Promise<{ success: boolean; sessionsMarked?: number; error?: string }> {
  if (!sessions.length) return { success: true, sessionsMarked: 0 };

  try {
    const userClient = await createClient();
    const { data: { user } } = await userClient.auth.getUser();
    const userId = user?.id ?? null;

    const admin = await createAdminClient();
    const now = new Date().toISOString();
    const planificacionKeys = getStepKeys("planificacion");

    // 1. Batch seed all planificacion step rows for each session (ignoreDuplicates
    //    so existing rows are untouched).
    const seedRows = sessions.flatMap(({ osiId, nroSesion }) =>
      planificacionKeys.map((key) => ({
        osi_id: osiId,
        nro_sesion: nroSesion,
        phase: "planificacion" as const,
        step_key: key,
        completed: false,
      })),
    );

    const { error: seedError } = await admin
      .from("capacitacion_proceso_steps")
      .upsert(seedRows, {
        onConflict: "osi_id,nro_sesion,phase,step_key",
        ignoreDuplicates: true,
      });

    if (seedError) {
      console.error("[markRequisicionEnviadaAdminForSessions] seed error:", seedError);
    }

    // 2. Batch upsert requisicion_enviada_admin as completed for each session.
    //    Uses onConflict WITHOUT ignoreDuplicates so existing rows get updated
    //    to completed=true (idempotent).
    const markRows = sessions.map(({ osiId, nroSesion }) => ({
      osi_id: osiId,
      nro_sesion: nroSesion,
      phase: "planificacion" as const,
      step_key: "requisicion_enviada_admin",
      completed: true,
      completed_at: now,
      completed_by: userId,
      notes: "Auto-marcada por creación de requisición externa",
    }));

    const { error: markError } = await admin
      .from("capacitacion_proceso_steps")
      .upsert(markRows, {
        onConflict: "osi_id,nro_sesion,phase,step_key",
      });

    if (markError) {
      console.error("[markRequisicionEnviadaAdminForSessions] mark error:", markError);
      return { success: false, error: markError.message };
    }

    return { success: true, sessionsMarked: sessions.length };
  } catch (err) {
    console.error("[markRequisicionEnviadaAdminForSessions] unexpected error:", err);
    return { success: false, error: "Error inesperado" };
  }
}

// ─── Session helpers for UI ──────────────────────────────────────────────────

/**
 * Extract per-session data from an OSI for UI display.
 * Priority: desglose_recursos_sesiones → sesiones_programadas → osi_sesion table.
 */
export async function getOSISessions(
  osiId: number,
  fallback?: {
    desglose_recursos_sesiones?: OSISesion[] | unknown[] | null;
    sesiones_programadas?: unknown[] | null;
  },
): Promise<OSISesion[]> {
  let osiSesionRows: OsiSesionRowFull[] = [];
  const stepsByNro = new Map<number, Map<string, ProcesoStepRecord>>();
  try {
    const admin = await createAdminClient();
    const [sesRes, stepsRes] = await Promise.all([
      admin
        .from("osi_sesion")
        .select("id, id_osi, nro_sesion, fecha, hora_inicio, hora_fin, fecha_reagendada, hora_reagendada, reagenda_count, fecha_ejecutada")
        .eq("id_osi", osiId)
        .order("nro_sesion", { ascending: true }),
      admin
        .from("capacitacion_proceso_steps")
        .select("*")
        .eq("osi_id", osiId)
        .eq("phase", "ejecucion")
        .eq("step_key", "en_proceso"),
    ]);
    osiSesionRows = (sesRes.data || []) as OsiSesionRowFull[];
    for (const st of (stepsRes.data || []) as ProcesoStepRecord[]) {
      const m = new Map<string, ProcesoStepRecord>();
      m.set(st.step_key, st);
      stepsByNro.set(st.nro_sesion, m);
    }
  } catch (err) {
    console.error("Error fetching osi_sesion:", err);
  }

  return toOSISessions(fallback || {}, osiSesionRows, stepsByNro);
}

// ─── Bulk backfill for completed OSIs ─────────────────────────────────────────

/**
 * One-time backfill: mark ALL process steps as completed for OSIs where
 * every session has already passed (no future session dates).
 * Intended for OSIs that were completed before the steps system existed.
 */
export async function bulkCompleteStepsForFinishedOsis(): Promise<{
  success: boolean;
  osisProcessed?: number;
  stepsMarked?: number;
  error?: string;
}> {
  try {
    const admin = await createAdminClient();
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    // 1. Fetch all capacitacion OSIs (non-pending)
    const { data: osis, error: osiError } = await admin
      .from("v_osi_formato_completo")
      .select("id_osi, fecha_inicio_real, desglose_recursos_sesiones, sesiones_programadas, sesiones_ejecucion, sesiones_solped")
      .ilike("tipo_servicio", "%capacitacion%")
      .not("nro_osi", "ilike", "%PEN-%");

    if (osiError) {
      console.error("Error fetching OSIs for backfill:", osiError);
      return { success: false, error: "Error al obtener OSIs" };
    }

    if (!osis || osis.length === 0) {
      return { success: true, osisProcessed: 0, stepsMarked: 0 };
    }

    // 2. Fetch osi_sesion rows as fallback for session dates
    const osiIds = osis.map((o: any) => o.id_osi);
    const osiSesionByOsi = new Map<number, OsiSesionRowFull[]>();
    try {
      const { data: sesionRows } = await admin
        .from("osi_sesion")
        .select("id_osi, nro_sesion, fecha, hora_inicio, hora_fin, fecha_reagendada, hora_reagendada, reagenda_count, fecha_ejecutada")
        .in("id_osi", osiIds)
        .order("nro_sesion", { ascending: true });
      if (sesionRows) {
        for (const row of sesionRows as any[]) {
          const list = osiSesionByOsi.get(row.id_osi) || [];
          list.push({
            nro_sesion: row.nro_sesion,
            fecha: row.fecha,
            hora_inicio: row.hora_inicio,
            hora_fin: row.hora_fin,
            fecha_reagendada: row.fecha_reagendada ?? null,
            hora_reagendada: row.hora_reagendada ?? null,
            reagenda_count: row.reagenda_count ?? 0,
            fecha_ejecutada: row.fecha_ejecutada ?? null,
          });
          osiSesionByOsi.set(row.id_osi, list);
        }
      }
    } catch (e) {
      console.error("Error fetching osi_sesion for backfill:", e);
    }

    // 3. Determine which OSIs have all sessions past
    const finishedOsiIds: number[] = [];
    for (const osi of osis as any[]) {
      const sessions = resolveSessions(osi, osiSesionByOsi.get(osi.id_osi));
      const allPast = sessions.every((s) => {
        if (s.fecha) {
          const sessionDateStr = s.fecha.split("T")[0];
          return sessionDateStr <= todayStr;
        }
        return false;
      });
      // Also accept OSIs with fecha_inicio_real in the past and no session dates
      if (!allPast && sessions.length === 1 && !sessions[0].fecha && osi.fecha_inicio_real) {
        const startDateStr = osi.fecha_inicio_real.split("T")[0];
        if (startDateStr <= todayStr) {
          finishedOsiIds.push(osi.id_osi);
          continue;
        }
      }
      if (allPast) {
        finishedOsiIds.push(osi.id_osi);
      }
    }

    if (finishedOsiIds.length === 0) {
      return { success: true, osisProcessed: 0, stepsMarked: 0 };
    }

    // 4. Fetch existing step rows for these OSIs
    const { data: existingSteps } = await admin
      .from("capacitacion_proceso_steps")
      .select("*")
      .in("osi_id", finishedOsiIds);

    // Build lookup: osiId → nroSesion → stepKey → record
    const stepsLookup = new Map<number, Map<number, Map<string, ProcesoStepRecord>>>();
    for (const row of (existingSteps || []) as ProcesoStepRecord[]) {
      let osiMap = stepsLookup.get(row.osi_id);
      if (!osiMap) { osiMap = new Map(); stepsLookup.set(row.osi_id, osiMap); }
      let sessionMap = osiMap.get(row.nro_sesion);
      if (!sessionMap) { sessionMap = new Map(); osiMap.set(row.nro_sesion, sessionMap); }
      sessionMap.set(row.step_key, row);
    }

    // 5. Build upserts: mark all steps as completed for all sessions of finished OSIs
    const upserts: {
      osi_id: number;
      nro_sesion: number;
      phase: string;
      step_key: string;
      completed: boolean;
      completed_at: string | null;
    }[] = [];

    for (const osiId of finishedOsiIds) {
      const osi = (osis as any[]).find((o) => o.id_osi === osiId)!;
      const sessions = resolveSessions(osi, osiSesionByOsi.get(osiId));
      const osiMap = stepsLookup.get(osiId) || new Map();

      for (const session of sessions) {
        const nroSesion = session.nro_sesion;
        const sessionMap = osiMap.get(nroSesion) || new Map();

        for (const step of ALL_STEPS) {
          const existing = sessionMap.get(step.key);
          if (existing?.completed) continue;
          upserts.push({
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: step.phase,
            step_key: step.key,
            completed: true,
            completed_at: existing?.completed_at || todayStr,
          });
        }
      }
    }

    if (upserts.length > 0) {
      const { error: upsertError } = await admin
        .from("capacitacion_proceso_steps")
        .upsert(upserts, { onConflict: "osi_id,nro_sesion,phase,step_key" });

      if (upsertError) {
        console.error("Error bulk completing steps:", JSON.stringify(upsertError, null, 2));
        return { success: false, error: "Error al marcar pasos" };
      }
    }

    return {
      success: true,
      osisProcessed: finishedOsiIds.length,
      stepsMarked: upserts.length,
    };
  } catch (err) {
    console.error("Unexpected error in bulkCompleteStepsForFinishedOsis:", err);
    return { success: false, error: "Error inesperado" };
  }
}

/**
 * Update or set material delivery method for material_enviado_facilitador step.
 * Allows digital or physical (with tracking number).
 */
export async function setMaterialEnvioStep({
  osiId,
  nroSesion = 1,
  tipoEnvio,
  guia = null,
  unmark = false,
}: {
  osiId: number;
  nroSesion?: number;
  tipoEnvio?: "digital" | "fisico";
  guia?: string | null;
  unmark?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(osiId) || osiId <= 0) {
    return { success: false, error: "OSI inválido" };
  }

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id ?? null;
    const now = new Date().toISOString();

    await ensureProcesoStepsExist(osiId, "planificacion", nroSesion);

    const { data: existing } = await supabase
      .from("capacitacion_proceso_steps")
      .select("id, step_metadata")
      .eq("osi_id", osiId)
      .eq("phase", "planificacion")
      .eq("nro_sesion", nroSesion)
      .eq("step_key", "material_enviado_facilitador")
      .maybeSingle();

    const currentMeta = (existing?.step_metadata as Record<string, unknown> | null) || {};

    if (unmark) {
      const updatedMeta = { ...currentMeta };
      delete updatedMeta.tipo_envio;
      delete updatedMeta.guia;
      delete updatedMeta.envio_updated_at;

      const { error: updateError } = await supabase
        .from("capacitacion_proceso_steps")
        .upsert(
          {
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "planificacion",
            step_key: "material_enviado_facilitador",
            completed: false,
            completed_at: null,
            completed_by: null,
            notes: null,
            step_metadata: updatedMeta,
          },
          { onConflict: "osi_id,nro_sesion,phase,step_key" },
        );

      if (updateError) {
        return { success: false, error: "Error al desmarcar el envío de material" };
      }
      clearSeguimientoServerCache();
      return { success: true };
    }

    if (!tipoEnvio) {
      return { success: false, error: "Debe indicar si el envío fue digital o físico" };
    }

    const cleanGuia = tipoEnvio === "fisico" ? (guia?.trim() || null) : null;
    if (tipoEnvio === "fisico" && !cleanGuia) {
      return { success: false, error: "Debe ingresar el número de guía para envío físico" };
    }

    const updatedMeta: Record<string, unknown> = {
      ...currentMeta,
      tipo_envio: tipoEnvio,
      guia: cleanGuia,
      envio_updated_at: now,
    };

    const noteText = tipoEnvio === "digital"
      ? "Digital"
      : `Físico - Guía: ${cleanGuia}`;

    const { error: updateError } = await supabase
      .from("capacitacion_proceso_steps")
      .upsert(
        {
          osi_id: osiId,
          nro_sesion: nroSesion,
          phase: "planificacion",
          step_key: "material_enviado_facilitador",
          completed: true,
          completed_at: now,
          completed_by: userId,
          notes: noteText,
          step_metadata: updatedMeta,
        },
        { onConflict: "osi_id,nro_sesion,phase,step_key" },
      );

    if (updateError) {
      console.error("[setMaterialEnvioStep] updateError:", updateError);
      return { success: false, error: "Error al registrar el envío de material" };
    }

    clearSeguimientoServerCache();
    return { success: true };
  } catch (err) {
    console.error("[setMaterialEnvioStep] unexpected error:", err);
    return { success: false, error: "Error inesperado al guardar el envío" };
  }
}

