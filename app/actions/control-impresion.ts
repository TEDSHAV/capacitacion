"use server";

import { createAdminClient, createClient } from "@/utils/supabase/server";
import {
  IMPRESION_START_ISO,
  buildBatchId,
  type LoteBatchKey,
  type LoteImpresionItem,
  type ImpresionCalculatorItem,
} from "@/lib/impresion-cutoff";

async function resolveCurrentUserInfo(): Promise<{
  userId: string | null;
  userName: string | null;
}> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return { userId: null, userName: null };

    const admin = await createAdminClient();
    const { data: usuario } = await admin
      .from("usuarios")
      .select("nombre_apellido")
      .eq("id_auth", user.id)
      .maybeSingle();

    return {
      userId: user.id,
      userName: usuario?.nombre_apellido || user.email || null,
    };
  } catch {
    return { userId: null, userName: null };
  }
}

async function resolveUserNamesMap(
  userIds: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return {};

  const admin = await createAdminClient();
  const { data } = await admin
    .from("usuarios")
    .select("id_auth, nombre_apellido")
    .in("id_auth", unique);

  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    if (row.id_auth && row.nombre_apellido) {
      map[row.id_auth] = row.nombre_apellido;
    }
  }
  return map;
}

/**
 * Fetch all certificate/carnet batches created from IMPRESION_START_ISO onward,
 * aggregated in Postgres (zero snapshot_contenido loaded).
 */
export async function getLotesImpresionAction(): Promise<{
  success: boolean;
  data: LoteImpresionItem[];
  error?: string;
}> {
  try {
    const admin = await createAdminClient();
    const { data, error } = await admin.rpc("get_lotes_impresion_summary", {
      p_created_since: IMPRESION_START_ISO,
    });

    if (error) {
      console.error("[control-impresion] get_lotes_impresion_summary error:", error);
      return { success: false, data: [], error: error.message };
    }

    const rows = (data ?? []) as Array<{
      nro_osi: number;
      id_curso: number;
      id_empresa: number | null;
      fecha_emision: string | null;
      company_name: string;
      course_name: string;
      emite_carnet: boolean;
      certificados_count: number;
      carnets_count: number;
      ultima_creacion: string | null;
      certificados_impresos: boolean;
      certificados_impresos_at: string | null;
      certificados_impresos_by: string | null;
      carnets_impresos: boolean;
      carnets_impresos_at: string | null;
      carnets_impresos_by: string | null;
      notas: string | null;
    }>;

    const userIds: string[] = [];
    for (const r of rows) {
      if (r.certificados_impresos_by) userIds.push(r.certificados_impresos_by);
      if (r.carnets_impresos_by) userIds.push(r.carnets_impresos_by);
    }
    const userNames = await resolveUserNamesMap(userIds);

    const items: LoteImpresionItem[] = rows.map((r) => ({
      batch_id: buildBatchId({
        nro_osi: r.nro_osi,
        id_curso: r.id_curso,
        id_empresa: r.id_empresa,
        fecha_emision: r.fecha_emision,
      }),
      nro_osi: r.nro_osi,
      id_curso: r.id_curso,
      id_empresa: r.id_empresa,
      fecha_emision: r.fecha_emision,
      company_name: r.company_name || "Sin empresa",
      course_name: r.course_name || "Sin curso",
      emite_carnet: Boolean(r.emite_carnet),
      certificados_count: Number(r.certificados_count || 0),
      carnets_count: Number(r.carnets_count || 0),
      ultima_creacion: r.ultima_creacion,
      certificados_impresos: Boolean(r.certificados_impresos),
      certificados_impresos_at: r.certificados_impresos_at,
      certificados_impresos_by_name: r.certificados_impresos_by
        ? userNames[r.certificados_impresos_by] ?? null
        : null,
      carnets_impresos: Boolean(r.carnets_impresos),
      carnets_impresos_at: r.carnets_impresos_at,
      carnets_impresos_by_name: r.carnets_impresos_by
        ? userNames[r.carnets_impresos_by] ?? null
        : null,
      notas: r.notas,
    }));

    return { success: true, data: items };
  } catch (err) {
    console.error("[control-impresion] Unexpected error:", err);
    return {
      success: false,
      data: [],
      error: err instanceof Error ? err.message : "Error inesperado",
    };
  }
}

/**
 * Helper to find-or-create a row in capacitacion_lotes_impresion safely
 * even when id_empresa or fecha_emision is NULL.
 */
async function upsertBatchRow(
  admin: Awaited<ReturnType<typeof createAdminClient>>,
  key: LoteBatchKey,
  fields: Record<string, unknown>
): Promise<{ error?: string }> {
  let findQuery = admin
    .from("capacitacion_lotes_impresion")
    .select("id")
    .eq("nro_osi", key.nro_osi)
    .eq("id_curso", key.id_curso);

  if (key.id_empresa === null || key.id_empresa === undefined) {
    findQuery = findQuery.is("id_empresa", null);
  } else {
    findQuery = findQuery.eq("id_empresa", key.id_empresa);
  }

  if (key.fecha_emision === null || key.fecha_emision === undefined) {
    findQuery = findQuery.is("fecha_emision", null);
  } else {
    findQuery = findQuery.eq("fecha_emision", key.fecha_emision);
  }

  const { data: existing, error: findErr } = await findQuery.maybeSingle();
  if (findErr) return { error: findErr.message };

  const nowIso = new Date().toISOString();

  if (existing?.id) {
    const { error: updErr } = await admin
      .from("capacitacion_lotes_impresion")
      .update({ ...fields, updated_at: nowIso })
      .eq("id", existing.id);
    if (updErr) return { error: updErr.message };
    return {};
  }

  const { error: insErr } = await admin
    .from("capacitacion_lotes_impresion")
    .insert({
      nro_osi: key.nro_osi,
      id_curso: key.id_curso,
      id_empresa: key.id_empresa ?? null,
      fecha_emision: key.fecha_emision ?? null,
      ...fields,
      updated_at: nowIso,
    });

  if (insErr) return { error: insErr.message };
  return {};
}

/**
 * Toggle printed status for either certificates or carnets of a single batch.
 */
export async function toggleLoteImpresionAction(
  key: LoteBatchKey,
  target: "certificados" | "carnets",
  printed: boolean
): Promise<{
  success: boolean;
  timestamp?: string | null;
  userName?: string | null;
  error?: string;
}> {
  try {
    const { userId, userName } = await resolveCurrentUserInfo();
    if (!userId) {
      return { success: false, error: "Sesión no autenticada" };
    }

    const admin = await createAdminClient();
    const nowIso = printed ? new Date().toISOString() : null;

    const fields =
      target === "certificados"
        ? {
            certificados_impresos: printed,
            certificados_impresos_at: nowIso,
            certificados_impresos_by: printed ? userId : null,
          }
        : {
            carnets_impresos: printed,
            carnets_impresos_at: nowIso,
            carnets_impresos_by: printed ? userId : null,
          };

    const res = await upsertBatchRow(admin, key, fields);
    if (res.error) {
      return { success: false, error: res.error };
    }

    return {
      success: true,
      timestamp: nowIso,
      userName: printed ? userName : null,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al actualizar estado",
    };
  }
}

/**
 * Bulk mark multiple batches as printed or pending.
 */
export async function bulkMarkLotesImpresosAction(
  batches: Array<LoteBatchKey & { hasCarnets?: boolean }>,
  target: "certificados" | "carnets" | "ambos",
  printed: boolean
): Promise<{
  success: boolean;
  updatedCount: number;
  timestamp?: string | null;
  userName?: string | null;
  error?: string;
}> {
  try {
    if (!batches || batches.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    const { userId, userName } = await resolveCurrentUserInfo();
    if (!userId) {
      return { success: false, updatedCount: 0, error: "Sesión no autenticada" };
    }

    const admin = await createAdminClient();
    const nowIso = printed ? new Date().toISOString() : null;

    const results = await Promise.all(
      batches.map(async (b) => {
        const fields: Record<string, unknown> = {};
        if (target === "certificados" || target === "ambos") {
          fields.certificados_impresos = printed;
          fields.certificados_impresos_at = nowIso;
          fields.certificados_impresos_by = printed ? userId : null;
        }
        if (
          (target === "carnets" || target === "ambos") &&
          b.hasCarnets !== false
        ) {
          fields.carnets_impresos = printed;
          fields.carnets_impresos_at = nowIso;
          fields.carnets_impresos_by = printed ? userId : null;
        }
        if (Object.keys(fields).length === 0) return { ok: true };
        const res = await upsertBatchRow(admin, b, fields);
        return { ok: !res.error, error: res.error };
      })
    );

    const updatedCount = results.filter((r) => r.ok).length;
    const firstErr = results.find((r) => !r.ok)?.error;

    return {
      success: updatedCount > 0 || !firstErr,
      updatedCount,
      timestamp: nowIso,
      userName: printed ? userName : null,
      error: firstErr,
    };
  } catch (err) {
    return {
      success: false,
      updatedCount: 0,
      error: err instanceof Error ? err.message : "Error en actualización masiva",
    };
  }
}

/**
 * Update optional short note for a batch.
 */
export async function updateLoteImpresionNotasAction(
  key: LoteBatchKey,
  notas: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { userId } = await resolveCurrentUserInfo();
    if (!userId) {
      return { success: false, error: "Sesión no autenticada" };
    }

    const trimmed = notas.trim();
    if (trimmed.length > 500) {
      return { success: false, error: "La nota no puede exceder 500 caracteres" };
    }

    const admin = await createAdminClient();
    const res = await upsertBatchRow(admin, key, {
      notas: trimmed.length > 0 ? trimmed : null,
    });

    if (res.error) return { success: false, error: res.error };
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error al guardar nota",
    };
  }
}

/**
 * Fetch lightweight OSI candidates for the Pending Print Calculator.
 */
export async function getImpresionCalculatorItemsAction(
  search?: string,
  limit: number = 250
): Promise<{
  success: boolean;
  data: ImpresionCalculatorItem[];
  error?: string;
}> {
  try {
    const admin = await createAdminClient();
    const { data, error } = await admin.rpc("get_impresion_calculator_items", {
      p_search: search?.trim() || null,
      p_limit: limit,
    });

    if (error) {
      console.error("[control-impresion] get_impresion_calculator_items error:", error);
      return { success: false, data: [], error: error.message };
    }

    const items: ImpresionCalculatorItem[] = ((data ?? []) as ImpresionCalculatorItem[]).map(
      (r) => ({
        osi_id: Number(r.osi_id),
        nro_osi: String(r.nro_osi),
        nro_osi_int: r.nro_osi_int != null ? Number(r.nro_osi_int) : null,
        company_name: r.company_name || "Sin empresa",
        course_name: r.course_name || "Sin curso",
        fecha_servicio: r.fecha_servicio,
        id_estatus: r.id_estatus != null ? Number(r.id_estatus) : null,
        emite_carnet: Boolean(r.emite_carnet),
        nota_aprobatoria: Number(r.nota_aprobatoria ?? 14),
        certificados_emitidos: Number(r.certificados_emitidos || 0),
        certificados_pendientes_impresion: Number(
          r.certificados_pendientes_impresion || 0
        ),
        carnets_emitidos: Number(r.carnets_emitidos || 0),
        carnets_pendientes_impresion: Number(r.carnets_pendientes_impresion || 0),
        lotes_total: Number(r.lotes_total || 0),
        lotes_cert_impresos: Number(r.lotes_cert_impresos || 0),
        lotes_carnet_impresos: Number(r.lotes_carnet_impresos || 0),
        participantes_facilitador_total: Number(
          r.participantes_facilitador_total || 0
        ),
        participantes_facilitador_aprobados: Number(
          r.participantes_facilitador_aprobados || 0
        ),
        participantes_ejecucion: Number(r.participantes_ejecucion || 0),
        participantes_max_solped: Number(r.participantes_max_solped || 0),
      })
    );

    return { success: true, data: items };
  } catch (err) {
    console.error("[control-impresion] Unexpected calculator error:", err);
    return {
      success: false,
      data: [],
      error: err instanceof Error ? err.message : "Error inesperado",
    };
  }
}
