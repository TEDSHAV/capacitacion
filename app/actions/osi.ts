"use server";

import { createClient, createAdminClient } from "@/utils/supabase/server";
import { cache } from "react";
import {
  Empresa,
  Usuario,
  Contacto,
  OSI,
  OSIFilters,
  OSISearchResult,
  OSIStatus,
  OSIMetrics,
  OSIManagement,
  SeguimientoPrefetchRows,
} from "@/types";
import {
  build_osi_preview_data,
  has_cap_cierre_certificados_step,
  type BuildOsiPreviewInput,
  type OsiPreviewData,
} from "@/lib/osi-formato";
import { resolveEffectiveSession, type RawOsiSesionDateFields } from "@/lib/osi-utils";

// Cached server actions for better performance
const getCachedOSIUsuarios = cache(async () => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("usuarios")
      .select("id, nombre_apellido")
      .eq("departamento", 2)
      .in("rol", [10, 2])
      .order("nombre_apellido");

    if (error) {
      // Usuarios table not available
      return { usuarios: [] };
    }

    return { usuarios: data || [] };
  } catch (err) {
    return { usuarios: [] };
  }
});

const getCachedOSIEmpresas = cache(async () => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("empresas")
      .select("id, razon_social, rif, direccion_fiscal, codigo_cliente")
      .order("razon_social");

    if (error) {
      // Empresas table not available
      return { empresas: [] };
    }

    return { empresas: data || [] };
  } catch (err) {
    return { empresas: [] };
  }
});

const getCachedOSICursos = cache(async () => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("catalogo_servicios")
      .select("id, nombre")
      .eq("esta_activo", true)
      .order("nombre");

    if (error) {
      // Catalogo_servicios table not available
      return { cursos: [] };
    }

    return { cursos: data || [] };
  } catch (err) {
    return { cursos: [] };
  }
});

const getCachedOSIContactos = cache(async () => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("contactos_empresas")
      .select("id, nombre_apellido, cargo, email, telefono, id_empresa")
      .order("nombre_apellido");

    if (error) {
      // Contactos table not available
      return { contactos: [] };
    }

    return { contactos: data || [] };
  } catch (err) {
    return { contactos: [] };
  }
});

const getCachedOSIServicios = cache(async () => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("catalogo_servicios")
      .select("id, nombre, tipo_servicio")
      .order("nombre");

    if (error) {
      // Servicios table not available
      return { servicios: [] };
    }

    return { servicios: data || [] };
  } catch (err) {
    return { servicios: [] };
  }
});

// Get all usuarios for OSI dropdown
export async function getOSIUsuarios() {
  return await getCachedOSIUsuarios();
}

// Get all empresas for OSI dropdown
export async function getOSIEmpresas() {
  return await getCachedOSIEmpresas();
}

// Get all cursos for OSI dropdown
export async function getOSICursos() {
  return await getCachedOSICursos();
}

// Get all contactos for OSI dropdown
export async function getOSIContactos() {
  return await getCachedOSIContactos();
}

// Get all servicios for OSI dropdown
export async function getOSIServicios() {
  return await getCachedOSIServicios();
}

// Get all OSIs with filtering (not cached as it's dynamic)
export async function getOSIs(filters?: {
  search?: string;
  empresa?: string;
  estado?: string;
  page?: number;
  limit?: number;
}) {
  try {
    const supabase = await createClient();
    const { search, empresa, estado, page = 1, limit = 50 } = filters || {};

    // Query ejecucion_osi table with proper filtering
    let query = supabase.from("ejecucion_osi").select("*", { count: "exact" });

    // Apply filters
    if (search && search.trim()) {
      query = query.or(
        `nro_osi.ilike.%${search}%,nombre_empresa.ilike.%${search}%,tema.ilike.%${search}%`,
      );
    }

    if (empresa && empresa.trim()) {
      query = query.eq("id_empresa", empresa);
    }

    if (estado && estado.trim()) {
      query = query.eq("id_estatus", estado);
    }

    // Apply pagination
    const offset = (page - 1) * limit;
    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query.order("fecha_emision", {
      ascending: false,
    });

    if (error) {
      console.error("Error fetching OSIs:", error);
      return {
        osis: [],
        total: 0,
        page,
        limit,
      };
    }

    return {
      osis: data || [],
      total: count || 0,
      page,
      limit,
    };
  } catch (err) {
    console.error("Unexpected error in getOSIs:", err);
    return {
      osis: [],
      total: 0,
      page: filters?.page || 1,
      limit: filters?.limit || 50,
    };
  }
}

// Get OSI statuses for lifecycle visualization (cached)
const getCachedOSIStatuses = cache(async (): Promise<OSIStatus[]> => {
  const supabase = await createClient();

  try {
    const { data, error } = await supabase
      .from("conf_estatus")
      .select("id, nombre_estado, color_hex, orden, es_estado_final")
      .eq("tabla_referencia", "ejecucion_osi")
      .order("orden", { ascending: true });

    if (error) {
      console.error("Error fetching OSI statuses:", error);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error("Unexpected error in getCachedOSIStatuses:", err);
    return [];
  }
});

// Get OSI statuses
export async function getOSIStatuses() {
  return await getCachedOSIStatuses();
}

// Get OSIs for management page with comprehensive filters
/**
 * Overlay effective rescheduled dates from `osi_sesion` and `capacitacion_proceso_steps`
 * onto a page of OSIManagement rows so lists and tracking show the active rescheduled date
 * in `fecha_inicio_real` / `fecha_fin_real`.
 */
async function overlayRescheduledDatesOnOsis(
  supabase: Awaited<ReturnType<typeof createClient>>,
  osis: OSIManagement[],
  preloaded?: { sesRows: unknown[]; stepRows: unknown[] },
): Promise<void> {
  const osiIds = osis.map((o) => o.id_osi).filter((id) => Number.isFinite(id) && id > 0);
  if (osiIds.length === 0) return;

  try {
    // Reuse rows already fetched in the caller's parallel batch when available
    // (saves a full sequential DB roundtrip on every list request).
    const [sesRes, stepsRes] = preloaded
      ? [
          { data: preloaded.sesRows },
          {
            data: (preloaded.stepRows as Array<{ phase?: string; step_key?: string }>).filter(
              (s) => s.phase === "ejecucion" && s.step_key === "en_proceso",
            ),
          },
        ]
      : await Promise.all([
          supabase
            .from("osi_sesion")
            .select("id_osi, nro_sesion, fecha, fecha_reagendada, reagenda_count, fecha_ejecutada")
            .in("id_osi", osiIds),
          supabase
            .from("capacitacion_proceso_steps")
            .select("osi_id, nro_sesion, phase, step_key, completed, step_metadata")
            .in("osi_id", osiIds)
            .eq("phase", "ejecucion")
            .eq("step_key", "en_proceso"),
        ]);

    const sesByOsi = new Map<number, Array<RawOsiSesionDateFields & { nro_sesion: number }>>();
    for (const s of (sesRes.data || []) as Array<RawOsiSesionDateFields & { id_osi: number; nro_sesion: number }>) {
      const list = sesByOsi.get(s.id_osi) || [];
      list.push(s);
      sesByOsi.set(s.id_osi, list);
    }

    const stepByOsiSes = new Map<string, { completed: boolean; step_metadata: Record<string, unknown> | null }>();
    for (const st of (stepsRes.data || []) as Array<{
      osi_id: number;
      nro_sesion: number;
      completed: boolean;
      step_metadata: Record<string, unknown> | null;
    }>) {
      stepByOsiSes.set(`${st.osi_id}:${st.nro_sesion ?? 1}`, {
        completed: Boolean(st.completed),
        step_metadata: st.step_metadata,
      });
    }

    for (const osi of osis) {
      const sesList = sesByOsi.get(osi.id_osi) || [];
      let hasReschedule = false;
      const effDates: string[] = [];

      if (sesList.length > 0) {
        for (const s of sesList) {
          const stepInfo = stepByOsiSes.get(`${osi.id_osi}:${s.nro_sesion ?? 1}`) ?? null;
          const eff = resolveEffectiveSession({ osiSesion: s, stepInfo });
          if (eff.is_rescheduled) hasReschedule = true;
          if (eff.fecha) effDates.push(eff.fecha.slice(0, 10));
        }
      } else {
        const stepInfo = stepByOsiSes.get(`${osi.id_osi}:1`) ?? null;
        const eff = resolveEffectiveSession({
          osiSesion: null,
          stepInfo,
          fallbackFecha: osi.fecha_inicio_real,
        });
        if (eff.is_rescheduled) {
          hasReschedule = true;
          if (eff.fecha) effDates.push(eff.fecha.slice(0, 10));
        }
      }

      if (hasReschedule) {
        effDates.sort();
        osi.fecha_planificada_original = osi.fecha_inicio_real;
        osi.fecha_inicio_real = effDates[0] ?? "";
        osi.fecha_fin_real = effDates[effDates.length - 1] ?? "";
        osi.is_rescheduled = true;
      }
    }
  } catch (err) {
    console.warn("[osi.ts] Non-fatal error overlaying rescheduled dates:", err);
  }
}

export async function getOSIsForManagement(
  filters: OSIFilters = {},
  page = 1,
  limit = 20,
  options: { includeSeguimientoPrefetch?: boolean } = {},
): Promise<OSISearchResult> {
  try {
    const supabase = await createClient();

    // Use the lightweight v_osi_lista view for list + count to avoid the
    // LATERAL aggregations in v_osi_formato_completo (Postgres can't push
    // column projections through ON-true LATERAL, so count:exact forces
    // full evaluation for ALL matching OSIs). Heavy fields
    // (desglose_recursos_sesiones, sesiones_programadas) are fetched
    // separately below for only the page's OSIs.
    // Skip expensive count:exact on page 1 for targeted nroOsi/search queries by
    // fetching limit+1 rows; if <= limit rows come back, totalCount is exact.
    const canSkipExactCount =
      page === 1 && Boolean(filters.nroOsi?.trim() || filters.search?.trim());

    let query = supabase
      .from("v_osi_lista")
      .select(
        "id_osi, nro_osi, nombre_empresa, id_empresa, id_estatus, servicio, tipo_servicio, ejecutivo_negocios, fecha_emision, fecha_inicio_real, fecha_fin_real, horas_academicas_ejecucion, sesiones_ejecucion, direccion_ejecucion, codigo_cliente, participantes_ejecucion, id_ciudad_direccion_ejecucion_efectiva",
        canSkipExactCount ? undefined : { count: "exact" },
      );

    // Filter by tipo_servicio - only capacitacion
    query = query.ilike("tipo_servicio", "%capacitacion%");

    // Exclude pending OSIs
    query = query.not("nro_osi", "ilike", "%PEN-%");

    // Apply other filters
    if (filters.tipoServicio) {
      query = query.eq("tipo_servicio", filters.tipoServicio);
    }

    // Apply other filters
    if (filters.companyName && filters.companyName.trim()) {
      query = query.ilike("nombre_empresa", `%${filters.companyName.trim()}%`);
    }

    if (filters.nroOsi && filters.nroOsi.trim()) {
      const cleanOsi = filters.nroOsi.replace(/^#|^osi[\s-]/i, "").trim();
      if (cleanOsi) {
        query = query.ilike("nro_osi", `%${cleanOsi}%`);
      }
    }

    if (filters.search && filters.search.trim()) {
      const safeQ = filters.search.trim().replace(/"/g, '""');
      query = query.or(`nro_osi.ilike."%${safeQ}%",nombre_empresa.ilike."%${safeQ}%"`);
    }

    if (filters.status) {
      const statusInt = parseInt(String(filters.status), 10);
      if (!isNaN(statusInt)) {
        query = query.eq("id_estatus", statusInt);
      }
    }

    if (filters.dateServiceFrom) {
      query = query.gte("fecha_inicio_real", filters.dateServiceFrom);
    }

    if (filters.dateServiceTo) {
      query = query.lte("fecha_inicio_real", filters.dateServiceTo);
    }

    if (filters.dateIssuedFrom) {
      query = query.gte("fecha_emision", `${filters.dateIssuedFrom}T00:00:00.000Z`);
    }

    if (filters.dateIssuedTo) {
      query = query.lte("fecha_emision", `${filters.dateIssuedTo}T23:59:59.999Z`);
    }

    if (filters.numSesionesMin !== undefined) {
      query = query.gte("sesiones_ejecucion", filters.numSesionesMin);
    }

    if (filters.numSesionesMax !== undefined) {
      query = query.lte("sesiones_ejecucion", filters.numSesionesMax);
    }

    if (filters.numHoursMin !== undefined) {
      query = query.gte("horas_academicas_ejecucion", filters.numHoursMin);
    }

    if (filters.numHoursMax !== undefined) {
      query = query.lte("horas_academicas_ejecucion", filters.numHoursMax);
    }

    if (filters.location && filters.location.trim()) {
      query = query.ilike("direccion_ejecucion", `%${filters.location.trim()}%`);
    }

    if (filters.ciudad) {
      const cityId = parseInt(String(filters.ciudad), 10);
      if (!isNaN(cityId)) {
        query = query.eq("id_ciudad_direccion_ejecucion_efectiva", cityId);
      }
    }

    if (filters.ejecutivo && filters.ejecutivo.trim()) {
      query = query.ilike("ejecutivo_negocios", `%${filters.ejecutivo.trim()}%`);
    }

    if (filters.servicio && filters.servicio.trim()) {
      query = query.ilike("servicio", `%${filters.servicio.trim()}%`);
    }

    if (filters.monthIssued) {
      const parts = filters.monthIssued.split("-").map(Number);
      if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        const start = new Date(Date.UTC(parts[0], parts[1] - 1, 1)).toISOString();
        const end = new Date(Date.UTC(parts[0], parts[1], 1)).toISOString();
        query = query.gte("fecha_emision", start).lt("fecha_emision", end);
      }
    }

    if (filters.stepKey && filters.stepKey.trim()) {
      const { data: stepRows, error: stepError } = await supabase
        .from("capacitacion_proceso_steps")
        .select("osi_id")
        .eq("step_key", filters.stepKey.trim())
        .eq("completed", true)
        .limit(10000);

      if (stepError) {
        console.error("Error fetching step OSIs:", stepError);
      }

      const stepOsiIds = Array.from(new Set((stepRows || []).map((r: any) => r.osi_id)));

      if (filters.includeOsiIds !== undefined) {
        const stepSet = new Set(stepOsiIds);
        filters.includeOsiIds = filters.includeOsiIds.filter((id) => stepSet.has(id));
      } else {
        filters.includeOsiIds = stepOsiIds;
      }
    }

    if (filters.includeOsiIds !== undefined) {
      if (filters.includeOsiIds.length === 0) {
        return {
          osis: [],
          totalCount: 0,
        };
      }
      query = query.in("id_osi", filters.includeOsiIds);
    }

    if (filters.excludeOsiIds && filters.excludeOsiIds.length > 0) {
      query = query.not("id_osi", "in", `(${filters.excludeOsiIds.join(",")})`);
    }

    // Apply pagination (fetch +1 when skipping exact count to detect overflow)
    const offset = (page - 1) * limit;
    const fetchLimit = canSkipExactCount ? limit + 1 : limit;
    query = query.range(offset, offset + fetchLimit - 1);

    // Run main query — sort by fecha_emision desc, then id_osi desc as fallback for nulls
    const { data: rawData, error, count } = await query
      .order("fecha_emision", { ascending: false, nullsFirst: false })
      .order("id_osi", { ascending: false });

    const hasMore = canSkipExactCount && (rawData?.length ?? 0) > limit;
    const data = hasMore ? rawData!.slice(0, limit) : rawData;

    if (error) {
      if ((error as any).code === "PGRST103") {
        return {
          osis: [],
          totalCount: count ?? 0,
        };
      }
      console.error("Error fetching OSIs for management:", error);
      return {
        osis: [],
        totalCount: 0,
      };
    }

    const osiIds = (data || []).map((osi: any) => osi.id_osi);

    // Fetch heavy fields (desglose_recursos_sesiones, sesiones_programadas)
    // from v_osi_formato_completo for ONLY the page's OSIs. LATERAL for ~limit
    // rows is fast; the expensive part was count:exact over the full view.
    // Everything below depends only on the page's OSI ids, so it all runs in ONE
    // parallel batch: enrichment, reschedule overlay inputs and (optionally) every
    // read the seguimiento auto-advance pipeline needs. Previously these were 4
    // sequential roundtrips (~150-250 ms each).
    const wantPrefetch = Boolean(options.includeSeguimientoPrefetch) && osiIds.length > 0;
    const admin = wantPrefetch ? await createAdminClient() : null;
    const certNros = Array.from(
      new Set(
        (data || [])
          .map((o: any) => parseInt(String(o.nro_osi ?? "").replace(/[^\d]/g, ""), 10))
          .filter((n: number) => Number.isFinite(n) && n > 0),
      ),
    ) as number[];
    const emptyRows = Promise.resolve({ data: [] as any[] });

    const [
      heavyResult,
      statuses,
      ackResult,
      sesRowsResult,
      stepRowsResult,
      assignRowsResult,
      ejecRowsResult,
      certRowsResult,
    ] = await Promise.all([
      osiIds.length > 0
        ? supabase
            .from("v_osi_formato_completo")
            .select("id_osi, desglose_recursos_sesiones, sesiones_programadas, sesiones_solped, sede, direccion_ejecucion_real")
            .in("id_osi", osiIds)
        : Promise.resolve({ data: null as any, error: null as any }),
      getOSIStatuses(),
      osiIds.length > 0
        ? supabase
            .from("facilitador_acknowledgments")
            .select("osi_id")
            .in("osi_id", osiIds)
        : Promise.resolve({ data: null }),
      osiIds.length > 0
        ? (admin ?? supabase)
            .from("osi_sesion")
            .select("id, id_osi, nro_sesion, fecha, hora_inicio, hora_fin, fecha_ejecutada, fecha_reagendada, hora_reagendada, reagenda_count")
            .in("id_osi", osiIds)
            .order("nro_sesion", { ascending: true })
        : emptyRows,
      osiIds.length > 0
        ? wantPrefetch
          ? admin!.from("capacitacion_proceso_steps").select("*").in("osi_id", osiIds)
          : supabase
              .from("capacitacion_proceso_steps")
              .select("osi_id, nro_sesion, phase, step_key, completed, step_metadata")
              .in("osi_id", osiIds)
              .eq("phase", "ejecucion")
              .eq("step_key", "en_proceso")
        : emptyRows,
      wantPrefetch
        ? admin!
            .from("facilitador_osi_assignments")
            .select("osi_id, facilitador_id, nro_sesion")
            .in("osi_id", osiIds)
            .eq("is_active", true)
        : emptyRows,
      wantPrefetch
        ? admin!.from("ejecucion_osi").select("id, nro_osi_secuencial").in("id", osiIds)
        : emptyRows,
      wantPrefetch && certNros.length > 0
        ? admin!
            .from("certificados")
            .select("nro_osi, created_at, fecha_emision")
            .in("nro_osi", certNros)
            .is("motivo_anulacion", null)
        : emptyRows,
    ]);

    const heavyMap = new Map<
      number,
      {
        desglose_recursos_sesiones: any;
        sesiones_programadas: any;
        sesiones_solped: number | null;
        sede: string | null;
        direccion_ejecucion_real: string | null;
      }
    >();
    if (heavyResult.data) {
      for (const row of heavyResult.data) {
        heavyMap.set(row.id_osi, {
          desglose_recursos_sesiones: row.desglose_recursos_sesiones,
          sesiones_programadas: row.sesiones_programadas,
          sesiones_solped: row.sesiones_solped ?? null,
          sede: row.sede || null,
          direccion_ejecucion_real: row.direccion_ejecucion_real || null,
        });
      }
    }

    const statusMap = new Map(statuses.map((s) => [s.id, s]));
    let acknowledgedOsiIds = new Set<number>();
    if (ackResult.data) {
      acknowledgedOsiIds = new Set(ackResult.data.map((a: any) => a.osi_id as number));
    }

    const enrichedOSIs = (data || []).map((osi: any) => {
      const status = statusMap.get(osi.id_estatus);
      const heavy = heavyMap.get(osi.id_osi);
      const sede = heavy?.sede || null;
      const direccion = (osi.direccion_ejecucion || heavy?.direccion_ejecucion_real || sede || "").trim();
      return {
        ...osi,
        sede,
        direccion_ejecucion: direccion,
        desglose_recursos_sesiones: heavy?.desglose_recursos_sesiones ?? null,
        sesiones_programadas: heavy?.sesiones_programadas ?? null,
        sesiones_solped: heavy?.sesiones_solped ?? null,
        status_name: status?.nombre_estado || "Desconocido",
        status_color: status?.color_hex || "#gray",
        status_order: status?.orden || 0,
        has_acknowledgment: acknowledgedOsiIds.has(osi.id_osi),
      } as OSIManagement;
    });

    await overlayRescheduledDatesOnOsis(supabase, enrichedOSIs, {
      sesRows: (sesRowsResult.data as unknown[]) || [],
      stepRows: (stepRowsResult.data as unknown[]) || [],
    });

    const seguimientoPrefetch: SeguimientoPrefetchRows | undefined = wantPrefetch
      ? {
          sesionRows: (sesRowsResult.data as Array<Record<string, unknown>>) || [],
          stepRows: (stepRowsResult.data as Array<Record<string, unknown>>) || [],
          assignmentRows: (assignRowsResult.data as Array<Record<string, unknown>>) || [],
          ejecRows: (ejecRowsResult.data as SeguimientoPrefetchRows["ejecRows"]) || [],
          certRows: (certRowsResult.data as SeguimientoPrefetchRows["certRows"]) || [],
          certNros,
        }
      : undefined;

    const resolvedCount = canSkipExactCount
      ? hasMore
        ? offset + limit + 1
        : (data?.length ?? 0)
      : (count || 0);

    return {
      osis: enrichedOSIs,
      totalCount: resolvedCount,
      seguimientoPrefetch,
    };
  } catch (err) {
    console.error("Unexpected error in getOSIsForManagement:", err);
    return {
      osis: [],
      totalCount: 0,
    };
  }
}

/**
 * Lightweight OSI list for the Gestión OSI dashboard.
 *
 * Uses `v_osi_lista` (~20 columns) instead of `v_osi_formato_completo`
 * (~80 columns including heavy JSONB) to drastically reduce payload and
 * query time. The details modal fetches full data on-demand if needed.
 *
 * Does NOT fetch `facilitador_acknowledgments` (the list badge was removed)
 * or `conf_estatus` enrichment (the table doesn't display status_name/color).
 */
export async function getOSIsForGestionOSI(
  filters: OSIFilters = {},
  page = 1,
  limit = 20,
  sortField: "nro_osi" | "fecha_emision" = "nro_osi",
  sortDirection: "asc" | "desc" = "desc",
): Promise<OSISearchResult> {
  try {
    const supabase = await createClient();

    let query = supabase
      .from("v_osi_lista")
      .select(
        "id_osi, nro_osi, nombre_empresa, id_empresa, id_estatus, servicio, tipo_servicio, ejecutivo_negocios, fecha_emision, fecha_inicio_real, fecha_fin_real, horas_academicas_ejecucion, sesiones_ejecucion, direccion_ejecucion, codigo_cliente, participantes_ejecucion, id_ciudad_direccion_ejecucion_efectiva",
        { count: "exact" },
      );

    // Only capacitacion
    query = query.ilike("tipo_servicio", "%capacitacion%");

    // Exclude pending OSIs
    query = query.not("nro_osi", "ilike", "%PEN-%");

    // Apply filters (same as getOSIsForManagement — all compatible with v_osi_lista)
    if (filters.companyName && filters.companyName.trim()) {
      query = query.ilike("nombre_empresa", `%${filters.companyName.trim()}%`);
    }

    if (filters.nroOsi && filters.nroOsi.trim()) {
      const cleanOsi = filters.nroOsi.replace(/^#|^osi[\s-]/i, "").trim();
      if (cleanOsi) {
        query = query.ilike("nro_osi", `%${cleanOsi}%`);
      }
    }

    if (filters.search && filters.search.trim()) {
      const safeQ = filters.search.trim().replace(/"/g, '""');
      query = query.or(`nro_osi.ilike."%${safeQ}%",nombre_empresa.ilike."%${safeQ}%"`);
    }

    if (filters.status) {
      const statusInt = parseInt(String(filters.status), 10);
      if (!isNaN(statusInt)) {
        query = query.eq("id_estatus", statusInt);
      }
    }

    if (filters.dateServiceFrom) {
      query = query.gte("fecha_inicio_real", filters.dateServiceFrom);
    }

    if (filters.dateServiceTo) {
      query = query.lte("fecha_inicio_real", filters.dateServiceTo);
    }

    if (filters.dateIssuedFrom) {
      query = query.gte("fecha_emision", `${filters.dateIssuedFrom}T00:00:00.000Z`);
    }

    if (filters.dateIssuedTo) {
      query = query.lte("fecha_emision", `${filters.dateIssuedTo}T23:59:59.999Z`);
    }

    if (filters.ejecutivo && filters.ejecutivo.trim()) {
      query = query.ilike("ejecutivo_negocios", `%${filters.ejecutivo.trim()}%`);
    }

    if (filters.servicio && filters.servicio.trim()) {
      query = query.ilike("servicio", `%${filters.servicio.trim()}%`);
    }

    if (filters.monthIssued) {
      const parts = filters.monthIssued.split("-").map(Number);
      if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        const start = new Date(Date.UTC(parts[0], parts[1] - 1, 1)).toISOString();
        const end = new Date(Date.UTC(parts[0], parts[1], 1)).toISOString();
        query = query.gte("fecha_emision", start).lt("fecha_emision", end);
      }
    }

    if (filters.location && filters.location.trim()) {
      query = query.ilike("direccion_ejecucion", `%${filters.location.trim()}%`);
    }

    if (filters.ciudad) {
      const cityId = parseInt(String(filters.ciudad), 10);
      if (!isNaN(cityId)) {
        query = query.eq("id_ciudad_direccion_ejecucion_efectiva", cityId);
      }
    }

    if (filters.numSesionesMin !== undefined) {
      query = query.gte("sesiones_ejecucion", filters.numSesionesMin);
    }

    if (filters.numSesionesMax !== undefined) {
      query = query.lte("sesiones_ejecucion", filters.numSesionesMax);
    }

    if (filters.numHoursMin !== undefined) {
      query = query.gte("horas_academicas_ejecucion", filters.numHoursMin);
    }

    if (filters.numHoursMax !== undefined) {
      query = query.lte("horas_academicas_ejecucion", filters.numHoursMax);
    }

    if (filters.includeOsiIds !== undefined) {
      if (filters.includeOsiIds.length === 0) {
        return {
          osis: [],
          totalCount: 0,
        };
      }
      query = query.in("id_osi", filters.includeOsiIds);
    }

    if (filters.excludeOsiIds && filters.excludeOsiIds.length > 0) {
      query = query.not("id_osi", "in", `(${filters.excludeOsiIds.join(",")})`);
    }

    // Pagination
    const offset = (page - 1) * limit;
    query = query.range(offset, offset + limit - 1);

    const isAsc = (sortDirection ?? filters.sortOrder ?? "desc") === "asc";
    const orderField = sortField ?? filters.sortBy ?? "nro_osi";

    let orderedQuery = query;
    if (orderField === "nro_osi") {
      orderedQuery = orderedQuery
        .order("nro_osi", { ascending: isAsc, nullsFirst: false })
        .order("id_osi", { ascending: isAsc });
    } else {
      orderedQuery = orderedQuery
        .order("fecha_emision", { ascending: isAsc, nullsFirst: false })
        .order("id_osi", { ascending: isAsc });
    }

    const { data, error, count } = await orderedQuery;

    if (error) {
      if ((error as any).code === "PGRST103") {
        return { osis: [], totalCount: count ?? 0 };
      }
      console.error("Error fetching OSIs for gestion-osi:", error);
      return { osis: [], totalCount: 0 };
    }

    // Collect city IDs from the page's OSIs and resolve names using module cache
    const cityIds = (data || [])
      .map((osi: any) => osi.id_ciudad_direccion_ejecucion_efectiva)
      .filter((id: any): id is number => typeof id === "number");
    const cityMap = await getCityNameMap(cityIds);

    // Map v_osi_lista rows to OSIManagement with defaults for missing fields.
    // batch-download-utils uses certificate snapshots for OSI data (id_empresa,
    // id_ciudad, etc.); the OSIManagement object only needs id_osi, nro_osi,
    // nombre_empresa for the download flow.
    const enrichedOSIs = (data || []).map((osi: any) => ({
      id_osi: osi.id_osi,
      nro_osi: osi.nro_osi || "",
      nombre_empresa: osi.nombre_empresa || "",
      id_empresa: osi.id_empresa || 0,
      id_servicio: 0,
      servicio: osi.servicio || "",
      tipo_servicio: osi.tipo_servicio || "",
      ejecutivo_negocios: osi.ejecutivo_negocios || "",
      fecha_inicio_real: osi.fecha_inicio_real,
      fecha_fin_real: osi.fecha_fin_real,
      fecha_emision: osi.fecha_emision,
      horas_academicas_ejecucion: osi.horas_academicas_ejecucion || 0,
      sesiones_ejecucion: osi.sesiones_ejecucion || 0,
      direccion_ejecucion: osi.direccion_ejecucion || "",
      id_ciudad_direccion_ejecucion_efectiva: osi.id_ciudad_direccion_ejecucion_efectiva ?? null,
      ciudad_ejecucion: osi.id_ciudad_direccion_ejecucion_efectiva
        ? cityMap.get(osi.id_ciudad_direccion_ejecucion_efectiva) ?? null
        : null,
      contenido_servicio: "",
      codigo_cliente: osi.codigo_cliente || 0,
      id_estatus: osi.id_estatus || 0,
      participantes_ejecucion: osi.participantes_ejecucion,
      certificado_impreso: false,
      // Fields not in v_osi_lista — defaults
      desglose_recursos_sesiones: null,
      sesiones_programadas: null,
    }) as OSIManagement);

    // Enrich with certificado_impreso directly on the server to avoid a client-side roundtrip
    if (enrichedOSIs.length > 0) {
      const certMap = await getCertificadoImpresoBatch(
        enrichedOSIs.map((o: any) => ({ id_osi: o.id_osi, nro_osi: o.nro_osi })),
      );
      for (const o of enrichedOSIs) {
        o.certificado_impreso = certMap.get(o.id_osi) ?? false;
      }
    }

    await overlayRescheduledDatesOnOsis(supabase, enrichedOSIs);

    return {
      osis: enrichedOSIs,
      totalCount: count || 0,
    };
  } catch (err) {
    console.error("Unexpected error in getOSIsForGestionOSI:", err);
    return { osis: [], totalCount: 0 };
  }
}

/**
 * Batch-check which OSIs have certificate records in the `certificados` table.
 *
 * `certificados.nro_osi` stores the raw sequential integer, while
 * `v_osi_lista.nro_osi` is a formatted string (e.g. "OSI-2024-001"). We parse
 * the digits from each OSI's nro_osi string and query `certificados` for
 * matching records — one lightweight IN-clause query on ~20 integer values,
 * selecting a single column.
 *
 * Returns a Map<id_osi, boolean> where true = has certificates issued.
 */
export async function getCertificadoImpresoBatch(
  osis: { id_osi: number; nro_osi: string }[],
): Promise<Map<number, boolean>> {
  const map = new Map<number, boolean>();
  if (osis.length === 0) return map;

  // Parse the sequential integer from each OSI's formatted nro_osi string
  const nroOsiIntToId = new Map<number, number>();
  const nroOsiInts: number[] = [];
  for (const osi of osis) {
    map.set(osi.id_osi, false);
    const digits = osi.nro_osi.replace(/[^\d]/g, "");
    if (digits) {
      const nroOsiInt = parseInt(digits, 10);
      if (!nroOsiIntToId.has(nroOsiInt)) {
        nroOsiIntToId.set(nroOsiInt, osi.id_osi);
        nroOsiInts.push(nroOsiInt);
      }
    }
  }
  if (nroOsiInts.length === 0) return map;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("certificados")
      .select("nro_osi")
      .in("nro_osi", nroOsiInts);
    if (error) return map;

    for (const row of data || []) {
      if (row.nro_osi == null) continue;
      const osiId = nroOsiIntToId.get(row.nro_osi);
      if (osiId !== undefined) {
        map.set(osiId, true);
      }
    }
  } catch (err) {
    console.error("Error in getCertificadoImpresoBatch:", err);
  }
  return map;
}

// Module-level cache of city names from cat_ciudades (~67 rows)
let _cityMapCache = new Map<number, string>();
let _cityMapCacheExpiresAt = 0;
const CITY_MAP_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function getCityNameMap(cityIds: number[]): Promise<Map<number, string>> {
  if (cityIds.length === 0 && _cityMapCache.size > 0) {
    return _cityMapCache;
  }
  const needsRefresh = _cityMapCache.size === 0 || Date.now() > _cityMapCacheExpiresAt;
  const missingIds = needsRefresh
    ? []
    : cityIds.filter((id) => !_cityMapCache.has(id));

  if (needsRefresh || missingIds.length > 0) {
    try {
      const supabase = await createClient();
      const query = supabase.from("cat_ciudades").select("id, nombre_ciudad");
      const { data } = needsRefresh
        ? await query
        : await query.in("id", missingIds);

      if (needsRefresh) {
        _cityMapCache = new Map((data || []).map((c: any) => [c.id, c.nombre_ciudad]));
        _cityMapCacheExpiresAt = Date.now() + CITY_MAP_CACHE_TTL_MS;
      } else {
        for (const c of data || []) {
          _cityMapCache.set(c.id, c.nombre_ciudad);
        }
      }
    } catch (err) {
      console.error("Error fetching city names:", err);
    }
  }
  return _cityMapCache;
}

// Get filter options for OSI management (cached 5 minutes — reference data
// that changes rarely: companies, ejecutivos, statuses, cities)
//
// Note: We can't use Next.js `unstable_cache` here because `createClient()`
// calls `cookies()` (a dynamic data source), which is disallowed inside a
// cache scope in Next.js 16+. Instead we use a simple module-level TTL cache.
let _filterOptionsCache: { data: any; expiresAt: number } | null = null;
const FILTER_OPTIONS_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function getOSIFilterOptions() {
  // Return cached data if still fresh
  if (_filterOptionsCache && Date.now() < _filterOptionsCache.expiresAt) {
    return _filterOptionsCache.data;
  }

  try {
    const supabase = await createClient();

    const [filterRpcResult, citiesResult] = await Promise.all([
      supabase.rpc("get_osi_filter_options"),
      supabase
        .from("cat_ciudades")
        .select("id, nombre_ciudad")
        .order("nombre_ciudad", { ascending: true }),
    ]);

    const rpcRows = filterRpcResult.data;
    const row = rpcRows && rpcRows.length > 0 ? rpcRows[0] : null;

    const cities = (citiesResult.data || []).map((c: any) => ({
      id: c.id,
      nombre_ciudad: c.nombre_ciudad,
    }));

    // Prime the city map cache
    if (_cityMapCache.size === 0) {
      _cityMapCache = new Map(cities.map((c) => [c.id, c.nombre_ciudad]));
      _cityMapCacheExpiresAt = Date.now() + CITY_MAP_CACHE_TTL_MS;
    }

    const result = {
      companies: row?.companies || [],
      ejecutivos: row?.ejecutivos || [],
      statuses: row?.statuses || [],
      cities,
    };

    _filterOptionsCache = {
      data: result,
      expiresAt: Date.now() + FILTER_OPTIONS_TTL_MS,
    };

    return result;
  } catch (err) {
    console.error("Error fetching OSI filter options:", err);
    return {
      companies: [],
      ejecutivos: [],
      statuses: [],
      cities: [],
    };
  }
}

/**
 * Get manual OSI batches (certificates not linked to a real OSI record)
 */
export async function getManualOSIBatchesAction(
  filters: OSIFilters = {},
  page = 1,
  limit = 20,
  sortDirection: "asc" | "desc" = "desc",
) {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("get_manual_osi_batches", {
      p_page: page,
      p_limit: limit,
      p_nro_osi: filters.nroOsi ?? null,
      p_company_name: filters.companyName ?? null,
    });

    if (error) throw error;

    const row = data?.[0];
    if (!row) {
      return {
        osis: [],
        totalCount: 0,
        metrics: { total_hours: 0, total_sesiones: 0, unique_companies: 0 },
      };
    }

    const batches = ((row.batches || []) as OSIManagement[]).slice();
    const isAsc = (sortDirection ?? filters.sortOrder ?? "desc") === "asc";
    batches.sort((a, b) => {
      const an = a.nro_osi || "";
      const bn = b.nro_osi || "";
      return isAsc
        ? an.localeCompare(bn, undefined, { numeric: true })
        : bn.localeCompare(an, undefined, { numeric: true });
    });

    return {
      osis: batches,
      totalCount: row.total_count ?? 0,
      metrics: {
        total_hours: 0,
        total_sesiones: 0,
        unique_companies: row.unique_companies ?? 0,
      },
    };
  } catch (err) {
    console.error("Error in getManualOSIBatchesAction:", err);
    return {
      osis: [],
      totalCount: 0,
      metrics: { total_hours: 0, total_sesiones: 0, unique_companies: 0 },
    };
  }
}

function as_mask_record(value: unknown): Record<string, boolean> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return null;
  const out: Record<string, boolean> = {};
  for (const [key, raw] of entries) {
    out[key] = Boolean(raw);
  }
  return out;
}

function resolve_public_cost_mask(
  recursos_rows: Array<{
    id_sesion?: number | null;
    public_cost_mask?: unknown;
  }>,
  desglose: unknown,
): Record<string, boolean> {
  const global_row = recursos_rows.find((r) => r.id_sesion == null);
  const from_global = as_mask_record(global_row?.public_cost_mask);
  if (from_global) return from_global;

  for (const row of recursos_rows) {
    const mask = as_mask_record(row.public_cost_mask);
    if (mask) return mask;
  }

  if (Array.isArray(desglose)) {
    for (const item of desglose) {
      if (!item || typeof item !== "object") continue;
      const mask = as_mask_record(
        (item as Record<string, unknown>).public_cost_mask,
      );
      if (mask) return mask;
    }
  }

  return {};
}

/**
 * Fetch and construct the canonical OSI preview data matching Shell's consulta-osi/preview
 */
export async function getOsiPreviewData(
  osiId: number | string,
  osiNumber?: string,
): Promise<{ data: OsiPreviewData | null; error: string | null }> {
  const numericId = typeof osiId === "string" ? parseInt(osiId.replace(/[^\d]/g, ""), 10) : Number(osiId);
  const hasValidNumericId = Number.isFinite(numericId) && numericId > 0;
  const cleanOsiNumber = osiNumber?.trim() || (typeof osiId === "string" && isNaN(numericId) ? osiId.trim() : undefined);

  if (!hasValidNumericId && !cleanOsiNumber) {
    return { data: null, error: "ID de OSI inválido" };
  }

  try {
    const supabase = await createClient();

    // 1. Resolve canonical view_row in v_osi_formato_completo (by id_osi, or fallback by nro_osi)
    let view_row: Record<string, unknown> | null = null;
    let viewRowError: string | null = null;

    if (hasValidNumericId) {
      const byIdRes = await supabase
        .from("v_osi_formato_completo")
        .select("*")
        .eq("id_osi", numericId)
        .maybeSingle();
      if (byIdRes.data) {
        view_row = byIdRes.data as Record<string, unknown>;
      } else if (byIdRes.error) {
        viewRowError = byIdRes.error.message;
      }
    }

    // If not found by id_osi, try finding by nro_osi (in case business nro_osi was passed)
    if (!view_row) {
      const searchNro = cleanOsiNumber || (hasValidNumericId ? String(numericId) : null);
      if (searchNro) {
        const byNroRes = await supabase
          .from("v_osi_formato_completo")
          .select("*")
          .eq("nro_osi", searchNro)
          .maybeSingle();
        if (byNroRes.data) {
          view_row = byNroRes.data as Record<string, unknown>;
          viewRowError = null;
        } else if (byNroRes.error && !viewRowError) {
          viewRowError = byNroRes.error.message;
        }
      }
    }

    if (!view_row) {
      return {
        data: null,
        error:
          viewRowError ||
          "No se encontró la información de la OSI en el sistema. Si se trata de una OSI histórica o ingresada manualmente, esta no dispone de formato oficial en cotizaciones.",
      };
    }

    const resolvedOsiId = Number(view_row.id_osi);

    const [
      baseRowResult,
      recursosResult,
      sesionesResult,
      stepsResult,
      serviciosResult,
    ] = await Promise.all([
      supabase
        .from("ejecucion_osi")
        .select("id, pretenciones_adicionales_osi, observaciones_adicionales_osi")
        .eq("id", resolvedOsiId)
        .maybeSingle(),
      supabase
        .from("osi_recursos_estimados")
        .select("id_sesion, public_cost_mask")
        .eq("id_osi", resolvedOsiId)
        .limit(50),
      supabase
        .from("osi_sesion")
        .select("nro_sesion, fecha, hora_inicio, fecha_ejecutada, hora_ejecutada")
        .eq("id_osi", resolvedOsiId)
        .order("nro_sesion", { ascending: true }),
      supabase
        .from("capacitacion_proceso_steps")
        .select("step_key, completed")
        .eq("osi_id", resolvedOsiId),
      supabase
        .from("catalogo_servicios")
        .select("id, nombre")
        .limit(500),
    ]);

    const osi_base_row = baseRowResult.data;
    const recursos_rows = (recursosResult.data ?? []) as Array<{
      id_sesion?: number | null;
      public_cost_mask?: unknown;
    }>;

    const servicio_nombre_by_id: Record<number, string> = {};
    for (const row of serviciosResult.data ?? []) {
      const id = Number(row.id ?? 0);
      const nombre = String(row.nombre ?? "").trim();
      if (id > 0 && nombre) {
        servicio_nombre_by_id[id] = nombre;
      }
    }

    const public_cost_mask = resolve_public_cost_mask(
      recursos_rows,
      (view_row as Record<string, unknown>).desglose_recursos_sesiones,
    );

    const id_ecc = Number(
      (view_row as Record<string, unknown>).id_ecc_actual ??
        (view_row as Record<string, unknown>).id_ecc_origen ??
        0,
    );

    let ecc_children: Record<string, unknown>[] = [];
    if (id_ecc > 0) {
      const { data: children } = await supabase
        .from("ecc_encabezado")
        .select(
          "servicio_id, numero_areas, numero_trabajadores, numero_puntos_evaluar, pretenciones_cliente, observaciones_cliente",
        )
        .eq("id_ecc_consolidada", id_ecc);
      ecc_children = (children ?? []) as Record<string, unknown>[];
    }

    const cap_proceso_steps = stepsResult.data;
    const cap_cierre_certificados_step_completed = has_cap_cierre_certificados_step(
      (cap_proceso_steps ?? []) as Array<{
        step_key?: unknown;
        completed?: unknown;
      }>,
    );

    const bundle: BuildOsiPreviewInput = {
      view_row: view_row as Record<string, unknown>,
      osi_base_row: (osi_base_row ?? null) as Record<string, unknown> | null,
      ecc_children,
      servicio_nombre_by_id,
      public_cost_mask,
      can_reveal_st_monetary: true,
      st_monetary_public_view: true,
      can_see_private_costs: true,
      cap_cierre_certificados_step_completed,
      osi_sesiones: (sesionesResult.data ?? []) as Array<Record<string, unknown>>,
    };

    const previewData = build_osi_preview_data(bundle);
    return { data: previewData, error: null };
  } catch (err) {
    console.error("Error in getOsiPreviewData:", err);
    return {
      data: null,
      error: err instanceof Error ? err.message : "Error al procesar el formato de la OSI",
    };
  }
}
