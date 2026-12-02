"use server";

import { createClient } from "@/utils/supabase/server";
import { cache } from "react";
import {
  type IndicadorEstado,
  type IndicadorFuente,
  type IndicadorFuenteEjecucion,
  type IndicadorOsiOption,
  type IndicadorOsiRow,
  type IndicadoresAggregates,
  type IndicadoresFilterOptions,
  type IndicadoresFilters,
  type IndicadoresResponse,
} from "@/types";
import { getFeriadosSet } from "@/app/actions/feriados";
import { businessDaysInclusive, parseDate } from "@/lib/business-days";

// Issuance deadline expressed in business days, inclusive of the execution
// day. Communicated to users as "72 horas": certificates must be issued
// within 3 business days of the last session execution date, excluding
// weekends and Venezuelan holidays. Execution day = day 1.
const PLAZO_BUSINESS_DAYS = 3;

// Rows with business days beyond this threshold are flagged "sospechoso"
// (data quality suspect) — highlighted amber in the table for auditor review.
// 90 business days ≈ ~180 calendar days.
const SOSPECHOSO_DIAS = 90;

// Supabase caps un-ranged selects at 1000 rows, so every batch fetch below
// pages explicitly. 50 pages = 50,000 rows, enough headroom while still
// bounding a runaway loop.
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

// `.in()` lists are serialized into the query string, so large id arrays are
// split into chunks to stay well under URL length limits.
const IN_CHUNK_SIZE = 300;

type PagedResult<T> = { data: T[] | null; error: { message: string } | null };

/**
 * Page through a Supabase select until a short page comes back.
 * `build` must apply a stable `.order()` so pages don't overlap or skip rows.
 */
async function fetchAllPages<T>(
  build: (from: number, to: number) => PromiseLike<PagedResult<T>>,
  label: string,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error(`[indicadores] Error fetching ${label} page ${page}:`, error);
      break;
    }
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

/** Like fetchAllPages, but splits `ids` into chunks and fetches them concurrently. */
async function fetchChunkedIn<T>(
  ids: number[],
  build: (chunk: number[], from: number, to: number) => PromiseLike<PagedResult<T>>,
  label: string,
): Promise<T[]> {
  if (ids.length === 0) return [];
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK_SIZE) {
    chunks.push(ids.slice(i, i + IN_CHUNK_SIZE));
  }
  const results = await Promise.all(
    chunks.map((chunk) => fetchAllPages<T>((from, to) => build(chunk, from, to), label)),
  );
  return results.flat();
}

function emptyAggregates(): IndicadoresAggregates {
  return {
    totalOsis: 0,
    totalEvaluadas: 0,
    dentro72: 0,
    fuera72: 0,
    pendientes: 0,
    pendientesEjecucion: 0,
    programadas: 0,
    noAplica: 0,
    pctCumplimiento: null,
    avgDias: null,
    maxDias: null,
    maxDiasOsi: null,
    minDias: null,
    enRiesgoPendientes: 0,
  };
}

type OsiViewRow = {
  id_osi: number | null;
  nro_osi: string | null;
  nombre_empresa: string | null;
  sede: string | null;
  id_sede: number | null;
  servicio: string | null;
  fecha_fin_real: string | null;
  fecha_emision: string | null;
  id_empresa: number | null;
  id_estatus: number | null;
  sesiones_ejecucion: number | null;
  tipo_servicio: string | null;
  id_estado_direccion_ejecucion_efectiva: number | null;
};

type SesionRow = {
  id_osi: number;
  nro_sesion: number;
  fecha: string;
  fecha_ejecutada: string | null;
};

type AssignmentRow = {
  osi_id: number;
  facilitador_id: number;
  nro_sesion: number | null;
  is_active: boolean | null;
  created_at: string | null;
  updated_at: string | null;
  facilitadores: unknown;
};

/**
 * Resolve, per OSI, the distinct facilitador(es) who actually taught its
 * sessions — reconstructed historically from the full assignment log rather
 * than the current `is_active` state. This matters because reassigning or
 * unassigning a facilitador only soft-deactivates the old row
 * (facilitador_osi_assignments is never hard-deleted), so filtering on
 * `is_active = true` at report time reflects *today's* assignment, not who
 * taught the session when it happened — and retroactively rewrites history
 * every time an assignment changes.
 *
 * For each session, we pick whichever assignment (session-specific, or the
 * `nro_sesion IS NULL` "all sessions" one as fallback) was in effect on the
 * session's execution date: created_at <= sessionDate AND
 * (is_active OR updated_at > sessionDate). An OSI with multiple sessions
 * taught by different facilitadores is credited to all of them (deduped),
 * not just one.
 */
function resolveHistoricalFacilitadoresPorOsi(
  sessionsByOsi: Map<number, { nroSesion: number; sessionDate: string }[]>,
  assignmentsByOsi: Map<number, AssignmentRow[]>,
): Map<number, string[]> {
  const result = new Map<number, string[]>();
  for (const [osiId, sessions] of sessionsByOsi.entries()) {
    const assignments = assignmentsByOsi.get(osiId) ?? [];
    if (!assignments.length || !sessions.length) continue;
    const names = new Set<string>();
    for (const session of sessions) {
      const isValidAt = (a: AssignmentRow) =>
        (!a.created_at || a.created_at <= session.sessionDate) &&
        (a.is_active || (!!a.updated_at && a.updated_at > session.sessionDate));
      // Prefer a session-specific assignment; fall back to the "all
      // sessions" (nro_sesion IS NULL) one, mirroring
      // getAssignmentByOSIAndSession's existing fallback behavior.
      let candidates = assignments.filter(
        (a) => a.nro_sesion === session.nroSesion && isValidAt(a),
      );
      if (!candidates.length) {
        candidates = assignments.filter(
          (a) => a.nro_sesion == null && isValidAt(a),
        );
      }
      if (!candidates.length) continue;
      // Most recently created candidate that was valid on the session date.
      const winner = candidates.reduce((best, cur) =>
        (cur.created_at ?? "") > (best.created_at ?? "") ? cur : best,
      );
      const facArr = winner.facilitadores as unknown as
        | { nombre_apellido: string | null }
        | { nombre_apellido: string | null }[]
        | null;
      const fac = Array.isArray(facArr) ? facArr[0] : facArr;
      if (fac?.nombre_apellido) names.add(fac.nombre_apellido);
    }
    if (names.size) result.set(osiId, Array.from(names));
  }
  return result;
}

export async function getIndicadoresCertificados72h(
  filters: IndicadoresFilters,
): Promise<{ data: IndicadoresResponse | null; error: string | null }> {
  try {
    const supabase = await createClient();

    // Fetch the holiday set for business-day calculations
    const holidays = await getFeriadosSet();

    // 1. Fetch capacitacion OSIs (exclude pending PEN-)
    // Date filters are applied post-fetch on fechaEjecucion (computed from
    // osi_sesion + fecha_fin_real), so we don't filter on fecha_fin_real here.
    const osis = await fetchAllPages<OsiViewRow>((from, to) => {
      let q = supabase
        .from("v_osi_formato_completo")
        .select(
          "id_osi, nro_osi, nombre_empresa, sede, id_sede, servicio, fecha_fin_real, fecha_emision, id_empresa, id_estatus, sesiones_ejecucion, tipo_servicio, id_estado_direccion_ejecucion_efectiva",
        )
        .ilike("tipo_servicio", "%capacitacion%")
        .not("nro_osi", "ilike", "%PEN-%");

      if (filters.osiIds?.length) q = q.in("id_osi", filters.osiIds);
      if (filters.empresaId) q = q.eq("id_empresa", filters.empresaId);
      if (filters.estadoId)
        q = q.eq("id_estado_direccion_ejecucion_efectiva", filters.estadoId);

      // id_osi is the stable tiebreaker that keeps pages from overlapping.
      return q
        .order("fecha_fin_real", { ascending: false, nullsFirst: false })
        .order("id_osi", { ascending: false })
        .range(from, to);
    }, "v_osi_formato_completo");

    if (osis.length === 0) {
      return { data: { rows: [], aggregates: emptyAggregates() }, error: null };
    }

    const osiIds = osis
      .map((o) => o.id_osi)
      .filter((v): v is number => v != null);

    // Map osiId -> numeric nro_osi (for joining certificados.nro_osi).
    // certificados.nro_osi references ejecucion_osi.nro_osi_secuencial (as
    // an integer). Instead of parsing the formatted nro_osi string from the
    // view (which is fragile), we query ejecucion_osi directly using id_osi
    // (the primary key) to get nro_osi_secuencial. This is the exact field
    // that certificados.nro_osi stores.
    const numericOsiByOsiId = new Map<number, number>();
    {
      const ejecucionRows = await fetchChunkedIn<{
        id: number;
        nro_osi_secuencial: string | number | null;
      }>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("ejecucion_osi")
            .select("id, nro_osi_secuencial")
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "ejecucion_osi",
      );
      for (const e of ejecucionRows) {
        const seq = e.nro_osi_secuencial;
        if (seq != null) {
          // nro_osi_secuencial is a string; parse to int (matches
          // certificados.nro_osi which is integer)
          const n = typeof seq === "number" ? seq : parseInt(String(seq), 10);
          if (Number.isFinite(n)) numericOsiByOsiId.set(e.id, n);
        }
      }
    }
    const numericOsis = Array.from(new Set(numericOsiByOsiId.values()));

    // 2. Batch fetch osi_sesion dates → compute the clock start date per OSI.
    //    For each session, track planned date and actual execution date.
    //    An OSI is fully executed when EVERY session has fecha_ejecutada populated.
    type SesionAggInfo = {
      totalSesiones: number;
      ejecutadasSesiones: number;
      maxFechaEjecutada: string | null;
      maxFechaPlanificada: string | null;
      allSessionsExecuted: boolean;
    };
    const sesionAggByOsi = new Map<number, SesionAggInfo>();
    const maxSesionFechaByOsi = new Map<number, string>();
    const usedFechaEjecutadaByOsi = new Set<number>();
    // Per-session dates (nro_sesion + effective date), used below to
    // historically resolve which facilitador taught each session.
    const sessionsByOsi = new Map<number, { nroSesion: number; sessionDate: string }[]>();
    {
      const sesionRows = await fetchChunkedIn<SesionRow>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("osi_sesion")
            .select("id_osi, nro_sesion, fecha, fecha_ejecutada")
            .in("id_osi", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "osi_sesion",
      );
      for (const s of sesionRows) {
        const agg = sesionAggByOsi.get(s.id_osi) ?? {
          totalSesiones: 0,
          ejecutadasSesiones: 0,
          maxFechaEjecutada: null,
          maxFechaPlanificada: null,
          allSessionsExecuted: false,
        };
        agg.totalSesiones += 1;
        if (s.fecha) {
          if (!agg.maxFechaPlanificada || s.fecha > agg.maxFechaPlanificada) {
            agg.maxFechaPlanificada = s.fecha;
          }
        }
        if (s.fecha_ejecutada) {
          agg.ejecutadasSesiones += 1;
          if (!agg.maxFechaEjecutada || s.fecha_ejecutada > agg.maxFechaEjecutada) {
            agg.maxFechaEjecutada = s.fecha_ejecutada;
          }
        }
        agg.allSessionsExecuted =
          agg.totalSesiones > 0 && agg.ejecutadasSesiones === agg.totalSesiones;
        sesionAggByOsi.set(s.id_osi, agg);

        // Per-session: prefer fecha_ejecutada, fall back to fecha
        const sessionDate = s.fecha_ejecutada ?? s.fecha;
        if (!sessionDate) continue;
        const cur = maxSesionFechaByOsi.get(s.id_osi) ?? null;
        if (!cur || sessionDate > cur) {
          maxSesionFechaByOsi.set(s.id_osi, sessionDate);
          // Track whether the winning session used fecha_ejecutada
          if (s.fecha_ejecutada) {
            usedFechaEjecutadaByOsi.add(s.id_osi);
          } else {
            usedFechaEjecutadaByOsi.delete(s.id_osi);
          }
        }
        const list = sessionsByOsi.get(s.id_osi) ?? [];
        list.push({ nroSesion: s.nro_sesion, sessionDate });
        sessionsByOsi.set(s.id_osi, list);
      }
    }

    // 3. Batch fetch certificados: MIN(created_at) + MIN(fecha_emision) +
    //    a facilitador per nro_osi.
    //    created_at (TIMESTAMPTZ, auto DEFAULT now()) is the PRIMARY source —
    //    it's when the certificate was actually registered in the system and
    //    cannot be edited by users. fecha_emision (DATE, user-typed) is the
    //    FALLBACK only; in practice it's frequently back-dated (a data check
    //    found it 3+ days earlier than created_at in ~60% of OSIs), so using
    //    it as the clock would overstate compliance.
    const certByNumericOsi = new Map<
      number,
      {
        minFechaEmision: string | null;
        minCreatedAt: string | null;
        facilitadorId: number | null;
        sedeId: number | null;
      }
    >();
    const facilitadorNames = new Map<number, string>();
    {
      // Pages through ALL cert rows: an OSI with many participants produces
      // one cert row per participant, so the default 1000-row cap would
      // silently drop most OSIs' certificates.
      const certs = await fetchChunkedIn<{
        nro_osi: number | null;
        fecha_emision: string | null;
        created_at: string | null;
        id_facilitador: number | null;
        id_sede: number | null;
        facilitadores: unknown;
      }>(
        numericOsis,
        (chunk, from, to) =>
          supabase
            .from("certificados")
            .select(
              "nro_osi, fecha_emision, created_at, id_facilitador, id_sede, facilitadores!inner(nombre_apellido)",
            )
            .in("nro_osi", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "certificados",
      );
      for (const c of certs) {
        if (c.nro_osi == null) continue;
        const ca = c.created_at ?? null;
        const fe = c.fecha_emision ?? null;
        const existing = certByNumericOsi.get(c.nro_osi);
        if (!existing) {
          certByNumericOsi.set(c.nro_osi, {
            minFechaEmision: fe,
            minCreatedAt: ca,
            facilitadorId: c.id_facilitador ?? null,
            sedeId: c.id_sede ?? null,
          });
        } else {
          // MIN(fecha_emision): earliest actual emission date (primary)
          if (fe && (!existing.minFechaEmision || fe < existing.minFechaEmision)) {
            existing.minFechaEmision = fe;
          }
          // MIN(created_at): earliest DB insert timestamp (fallback)
          if (ca && (!existing.minCreatedAt || ca < existing.minCreatedAt)) {
            existing.minCreatedAt = ca;
          }
          if (existing.facilitadorId == null && c.id_facilitador != null) {
            existing.facilitadorId = c.id_facilitador;
          }
          if (existing.sedeId == null && c.id_sede != null) {
            existing.sedeId = c.id_sede;
          }
        }
        if (c.id_facilitador != null) {
          const facArr = c.facilitadores as unknown as
            | { nombre_apellido: string | null }
            | { nombre_apellido: string | null }[]
            | null;
          const fac = Array.isArray(facArr) ? facArr[0] : facArr;
          if (fac?.nombre_apellido) {
            facilitadorNames.set(c.id_facilitador, fac.nombre_apellido);
          }
        }
      }
    }

    // 3b. Batch fetch ALL facilitador_osi_assignments rows (not just
    //     is_active=true) for the "por facilitador de sesión" dimension, so
    //     we can reconstruct who was actually assigned at each session's
    //     execution time rather than who is currently assigned. Rows are
    //     never hard-deleted (reassignment/unassignment only flips
    //     is_active), so the full history is available.
    const assignmentsByOsi = new Map<number, AssignmentRow[]>();
    {
      const assignRows = await fetchChunkedIn<AssignmentRow>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("facilitador_osi_assignments")
            .select(
              "osi_id, facilitador_id, nro_sesion, is_active, created_at, updated_at, facilitadores!inner(nombre_apellido)",
            )
            .in("osi_id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "facilitador_osi_assignments",
      );
      for (const a of assignRows) {
        const list = assignmentsByOsi.get(a.osi_id) ?? [];
        list.push(a);
        assignmentsByOsi.set(a.osi_id, list);
      }
    }
    const sessionFacilitadorNamesByOsi = resolveHistoricalFacilitadoresPorOsi(
      sessionsByOsi,
      assignmentsByOsi,
    );

    // 3c. Batch fetch sede names from empresa_sedes. The sede is stored on
    //     certificados.id_sede (set when certificates are issued), not
    //     reliably on the OSI view. We collect id_sede from both the view
    //     and the certificados fetch above, then resolve names via
    //     empresa_sedes.nombre_sede.
    const sedeNameById = new Map<number, string>();
    const sedeIdsFromView = osis
      .map((o) => o.id_sede)
      .filter((v): v is number => v != null);
    const sedeIdsFromCerts = Array.from(certByNumericOsi.values())
      .map((c) => c.sedeId)
      .filter((v): v is number => v != null);
    const sedeIds = Array.from(new Set([...sedeIdsFromView, ...sedeIdsFromCerts]));
    {
      const sedeRows = await fetchChunkedIn<{ id: number; nombre_sede: string }>(
        sedeIds,
        (chunk, from, to) =>
          supabase
            .from("empresa_sedes")
            .select("id, nombre_sede")
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "empresa_sedes",
      );
      for (const s of sedeRows) {
        sedeNameById.set(s.id, s.nombre_sede);
      }
    }

    // 3d. Batch fetch manual SLA date adjustments from capacitacion_indicadores_ajustes.
    //     Allows overriding fechaEjecucion and/or fechaEmision strictly for the
    //     indicadores 72h compliance calculations, without altering operational tables.
    type AjusteRow = {
      osi_id: number;
      fecha_ejecucion: string | null;
      fecha_emision: string | null;
      motivo: string | null;
      updated_at: string | null;
      emitido_en_otra_osi?: boolean | null;
      osi_referencia_id?: number | null;
      nro_osi_referencia?: string | null;
    };
    const ajustesByOsi = new Map<number, AjusteRow>();
    {
      const ajRows = await fetchChunkedIn<AjusteRow>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("capacitacion_indicadores_ajustes")
            .select("*")
            .in("osi_id", chunk)
            .order("osi_id", { ascending: true })
            .range(from, to),
        "capacitacion_indicadores_ajustes",
      );
      for (const a of ajRows) {
        ajustesByOsi.set(a.osi_id, a);
      }
    }

    // 3c. Facilitator upload records (ejecucion_osi_asistencia)
    // Used to detect whether documentation was submitted by the facilitator on time,
    // identifying bottlenecks without penalizing internal Capacitación processing.
    interface UploadRecord {
      osi_id: number;
      category: string | null;
      created_at: string;
    }
    const uploadsByOsi = new Map<number, UploadRecord[]>();
    {
      const upRows = await fetchChunkedIn<UploadRecord>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("ejecucion_osi_asistencia")
            .select("osi_id, category, created_at")
            .in("osi_id", chunk)
            .order("created_at", { ascending: true })
            .range(from, to),
        "ejecucion_osi_asistencia",
      );
      for (const u of upRows) {
        const list = uploadsByOsi.get(u.osi_id) || [];
        list.push(u);
        uploadsByOsi.set(u.osi_id, list);
      }
    }

    // 3e. Cross-pollinate uploads across candidate multi-OSI companions
    // When multiple OSIs correspond to the same course execution (same date and normalized service topic),
    // facilitators typically submit the signed attendance list, qualification sheet, and photos under one
    // representative OSI. Sibling OSIs share these uploads so they are not falsely flagged with missing supports.
    const consolidatedUploadsByOsi = new Map<number, UploadRecord[]>();
    {
      const osisByKey = new Map<string, number[]>();
      for (const o of osis) {
        const osiId = o.id_osi ?? 0;
        const agg = sesionAggByOsi.get(osiId);
        const aj = ajustesByOsi.get(osiId);
        const d =
          aj?.fecha_ejecucion ||
          agg?.maxFechaEjecutada ||
          agg?.maxFechaPlanificada ||
          o.fecha_fin_real;
        if (!d) continue;
        const dateKey = d.slice(0, 10);
        const svcKey = (o.servicio || "")
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]/g, "");
        if (!svcKey) continue;
        const key = `${dateKey}_${svcKey}`;
        const list = osisByKey.get(key) || [];
        list.push(osiId);
        osisByKey.set(key, list);
      }

      for (const [, groupIds] of osisByKey.entries()) {
        const allGroupUploads: UploadRecord[] = [];
        for (const id of groupIds) {
          const ups = uploadsByOsi.get(id) || [];
          allGroupUploads.push(...ups);
        }
        for (const id of groupIds) {
          consolidatedUploadsByOsi.set(id, allGroupUploads);
        }
      }
    }

    // 4. Build per-OSI rows
    const facilitadorIdByOsi = new Map<number, number | null>();
    const nowDate = new Date();
    const allRows: IndicadorOsiRow[] = osis.map((o) => {
      const osiId = o.id_osi ?? 0;
      const fechaFinReal = o.fecha_fin_real ?? null;

      const agg = sesionAggByOsi.get(osiId);
      const isEjecutada =
        agg && agg.totalSesiones > 0
          ? agg.allSessionsExecuted
          : o.id_estatus === 12; // OSI_ESTATUS.EJECUTADO

      // Clock end: MIN(created_at) (primary) || MIN(fecha_emision) (fallback)
      const numericOsi = numericOsiByOsiId.get(osiId) ?? null;
      const cert = numericOsi != null ? certByNumericOsi.get(numericOsi) : undefined;
      const minFechaEmision = cert?.minFechaEmision ?? null;
      const minCreatedAt = cert?.minCreatedAt ?? null;
      const facilitadorId = cert?.facilitadorId ?? null;
      const certSedeId = cert?.sedeId ?? null;
      facilitadorIdByOsi.set(osiId, facilitadorId);

      let fechaEmision: string | null = null;
      let fuenteEmision: IndicadorFuente | null = null;
      if (minCreatedAt) {
        fechaEmision = minCreatedAt;
        fuenteEmision = "created_at";
      } else if (minFechaEmision) {
        fechaEmision = minFechaEmision;
        fuenteEmision = "fecha_emision";
      }

      // Clock start / execution reference date:
      // If certificates were already issued, we prefer maxFechaEjecutada and fall back to
      // maxFechaPlanificada / fecha_fin_real (legacy / unrecorded execution steps).
      // If certificates have NOT been issued:
      // - When isEjecutada: execution date is maxFechaEjecutada || fechaFinReal
      // - When !isEjecutada: execution is still pending; the reference date is the planned date (maxFechaPlanificada || fechaFinReal)
      let fechaEjecucion: string | null;
      let fuenteEjecucion: IndicadorFuenteEjecucion | null;
      if (fechaEmision) {
        if (agg?.maxFechaEjecutada) {
          fechaEjecucion = agg.maxFechaEjecutada;
          fuenteEjecucion = "fecha_ejecutada";
        } else if (agg?.maxFechaPlanificada) {
          fechaEjecucion = agg.maxFechaPlanificada;
          fuenteEjecucion = "sesiones";
        } else if (fechaFinReal) {
          fechaEjecucion = fechaFinReal;
          fuenteEjecucion = "fecha_fin_real";
        } else {
          fechaEjecucion = null;
          fuenteEjecucion = null;
        }
      } else {
        if (isEjecutada) {
          if (agg?.maxFechaEjecutada) {
            fechaEjecucion = agg.maxFechaEjecutada;
            fuenteEjecucion = "fecha_ejecutada";
          } else if (fechaFinReal) {
            fechaEjecucion = fechaFinReal;
            fuenteEjecucion = "fecha_fin_real";
          } else {
            fechaEjecucion = null;
            fuenteEjecucion = null;
          }
        } else {
          if (agg?.maxFechaPlanificada) {
            fechaEjecucion = agg.maxFechaPlanificada;
            fuenteEjecucion = "sesiones";
          } else if (fechaFinReal) {
            fechaEjecucion = fechaFinReal;
            fuenteEjecucion = "fecha_fin_real";
          } else {
            fechaEjecucion = null;
            fuenteEjecucion = null;
          }
        }
      }

      // Track original system calculations
      const originalFechaEjecucion = fechaEjecucion;
      const originalFuenteEjecucion = fuenteEjecucion;
      const originalFechaEmision = fechaEmision;
      const originalFuenteEmision = fuenteEmision;

      // Apply manual adjustments if registered for this OSI
      const ajuste = ajustesByOsi.get(osiId);
      const fechaEjecucionAjustada = Boolean(ajuste?.fecha_ejecucion);
      const fechaEmisionAjustada = Boolean(ajuste?.fecha_emision);

      if (fechaEjecucionAjustada && ajuste?.fecha_ejecucion) {
        fechaEjecucion = ajuste.fecha_ejecucion;
        fuenteEjecucion = "ajuste_manual";
      }

      if (fechaEmisionAjustada && ajuste?.fecha_emision) {
        fechaEmision = ajuste.fecha_emision;
        fuenteEmision = "ajuste_manual";
      }

      // If user specified an actual execution date, consider service executed
      const effectiveIsEjecutada = fechaEjecucionAjustada ? true : isEjecutada;

      let diasHabiles: number | null = null;
      let estado: IndicadorEstado;
      let brechaDias: number | null = null;
      let sospechoso = false;

      if (!fechaEjecucion) {
        estado = "no_aplica";
      } else {
        const execDate = parseDate(fechaEjecucion);
        if (execDate > nowDate) {
          // "programada": execution date is in the future — the 72h clock
          // hasn't started yet.
          estado = "programada";
        } else if (!fechaEmision) {
          if (!effectiveIsEjecutada) {
            // Service has NOT been provided / execution is still pending.
            // These OSIs are pending certificate issuance purely because the
            // training hasn't occurred yet, not due to administrative issuance delays.
            estado = "pendiente_ejecucion";
            brechaDias = null;
          } else {
            // Service WAS executed, but certificates have NOT been issued yet.
            // Active delay in certificate issuance (72h clock is ticking from execution date).
            estado = "pendiente";
            brechaDias =
              businessDaysInclusive(execDate, nowDate, holidays) - PLAZO_BUSINESS_DAYS;
          }
        } else {
          const certDate = parseDate(fechaEmision);
          diasHabiles = businessDaysInclusive(execDate, certDate, holidays);

          // Pre-generated cert (created before execution): flag as sospechoso
          if (certDate < execDate) {
            diasHabiles = 0;
            estado = "dentro";
            sospechoso = true;
          } else if (diasHabiles <= PLAZO_BUSINESS_DAYS) {
            estado = "dentro";
          } else {
            estado = "fuera";
            brechaDias = diasHabiles - PLAZO_BUSINESS_DAYS;
          }

          // Flag extreme values as sospechoso for auditor review
          if (diasHabiles > SOSPECHOSO_DIAS) {
            sospechoso = true;
          }
        }
      }

      // Facilitator uploads & bottleneck evaluation
      // Checks uploads directly under this OSI or shared from multi-OSI companions
      const osiUploads =
        consolidatedUploadsByOsi.get(osiId) || uploadsByOsi.get(osiId) || [];
      const hasAsistencia = osiUploads.some((u) => u.category === "lista_asistencia");
      const hasCalificacion = osiUploads.some((u) => u.category === "hoja_calificacion");
      const hasFotos = osiUploads.some((u) => u.category === "material_fotografico");
      const soportesCompletos = hasAsistencia && hasCalificacion && hasFotos;

      // Determine date when required supports were uploaded (or latest upload date)
      let fechaCargaSoportes: string | null = null;
      if (soportesCompletos) {
        const requiredUploads = osiUploads.filter(
          (u) =>
            u.category === "lista_asistencia" ||
            u.category === "hoja_calificacion" ||
            u.category === "material_fotografico"
        );
        const dates = requiredUploads.map((u) => u.created_at).sort();
        fechaCargaSoportes = dates[dates.length - 1] ?? null;
      } else if (osiUploads.length > 0) {
        const dates = osiUploads.map((u) => u.created_at).sort();
        fechaCargaSoportes = dates[dates.length - 1] ?? null;
      }

      // Calculate latency in business days for facilitator uploading documentation
      let diasCargaFacilitador: number | null = null;
      if (fechaEjecucion && fechaCargaSoportes) {
        const execDate = parseDate(fechaEjecucion);
        const uploadDate = parseDate(fechaCargaSoportes);
        diasCargaFacilitador = businessDaysInclusive(execDate, uploadDate, holidays);
      }

      // Determine delay attribution
      let atribucionDemora: "demora_facilitador" | "en_gestion" | null = null;
      let atribucionDetalle: string | null = null;

      if (estado === "fuera") {
        // Certificates HAVE ALREADY BEEN ISSUED.
        // It is contradictory and inaccurate to state "soportes pendientes" once certificates exist.
        // Delay is only attributed to the facilitator if there is evidence they submitted files late.
        if (diasCargaFacilitador != null && diasCargaFacilitador > PLAZO_BUSINESS_DAYS) {
          atribucionDemora = "demora_facilitador";
          atribucionDetalle = `Facilitador remitió soportes con retraso (${diasCargaFacilitador} días hábiles tras ejecución; plazo: ${PLAZO_BUSINESS_DAYS}d)`;
        } else {
          atribucionDemora = "en_gestion";
          atribucionDetalle =
            diasCargaFacilitador != null
              ? `Soportes recibidos en plazo (${diasCargaFacilitador}d). En trámite interno de emisión`
              : "Certificados emitidos. En trámite interno de emisión";
        }
      } else if (estado === "pendiente" && (brechaDias ?? 0) > 0) {
        if (!soportesCompletos) {
          atribucionDemora = "demora_facilitador";
          atribucionDetalle = "En espera de entrega completa de soportes por el facilitador para emitir";
        } else if (diasCargaFacilitador != null && diasCargaFacilitador > PLAZO_BUSINESS_DAYS) {
          atribucionDemora = "demora_facilitador";
          atribucionDetalle = `Facilitador remitió soportes con demora (${diasCargaFacilitador}d tras ejecución). En trámite interno de emisión`;
        } else {
          atribucionDemora = "en_gestion";
          atribucionDetalle = "Soportes recibidos. En trámite interno de emisión";
        }
      }

      const facilitadorNombre =
        facilitadorId != null ? facilitadorNames.get(facilitadorId) ?? null : null;
      // Historically-resolved facilitador(es) who taught this OSI's
      // sessions, joined into a single display string (may list more than
      // one if the sessions had different facilitadores).
      const facilitadorSesionNombres = sessionFacilitadorNamesByOsi.get(osiId) ?? [];
      const facilitadorSesionNombre =
        facilitadorSesionNombres.length ? facilitadorSesionNombres.join(", ") : null;

      return {
        osiId,
        nroOsi: o.nro_osi ?? "",
        empresa: o.nombre_empresa ?? "",
        // Resolve sede name in priority order:
        // 1. certificados.id_sede → empresa_sedes.nombre_sede (most reliable,
        //    set when certificates are issued)
        // 2. v_osi_formato_completo.id_sede → empresa_sedes.nombre_sede
        //    (fallback if OSI view has it but certs don't)
        // 3. v_osi_formato_completo.sede (manual text field, last resort)
        sede:
          (certSedeId != null ? sedeNameById.get(certSedeId) : null) ??
          (o.id_sede != null ? sedeNameById.get(o.id_sede) : null) ??
          o.sede ??
          null,
        servicio: o.servicio ?? "",
        fechaEjecucion,
        fuenteEjecucion,
        fechaEmision,
        fuenteEmision,
        diasHabiles,
        estado,
        brechaDias,
        facilitadorNombre,
        facilitadorSesionNombre,
        sesiones: o.sesiones_ejecucion ?? null,
        sospechoso,
        isEjecutada: effectiveIsEjecutada,
        originalFechaEjecucion,
        originalFuenteEjecucion,
        originalFechaEmision,
        originalFuenteEmision,
        fechaEjecucionAjustada,
        fechaEmisionAjustada,
        motivoAjuste: ajuste?.motivo ?? null,
        ajusteUpdatedAt: ajuste?.updated_at ?? null,
        emitidoEnOtraOsi:
          Boolean(ajuste?.emitido_en_otra_osi) ||
          Boolean(ajuste?.nro_osi_referencia) ||
          Boolean(ajuste?.motivo && /emitid[oa]s?\s+en\s+osi/i.test(ajuste.motivo)),
        nroOsiReferencia:
          ajuste?.nro_osi_referencia ??
          (ajuste?.motivo?.match(/OSI-[\w-]+/i)?.[0] ?? null),
        osiReferenciaId: ajuste?.osi_referencia_id ?? null,
        fechaCargaSoportes,
        diasCargaFacilitador,
        soportesCompletos,
        atribucionDemora,
        atribucionDetalle,
      };
    });

    // 4b. Consolidate Multi-OSI Service Groups
    // Multiple OSIs may correspond to 1 actual training course/service delivery.
    // In such cases, secondary OSIs reference a primary OSI (osi_referencia_id / nro_osi_referencia).
    // The service group is evaluated collectively so that 1 service = 1 unit of measurement in SLA (72h).
    const rowById = new Map<number, IndicadorOsiRow>();
    const rowByNro = new Map<string, IndicadorOsiRow>();
    for (const r of allRows) {
      rowById.set(r.osiId, r);
      if (r.nroOsi) {
        rowByNro.set(r.nroOsi.trim().toLowerCase(), r);
      }
    }

    // Auto-link candidate Multi-OSI services (coinciding in execution date & course topic)
    // that have not been explicitly separated or manually adjusted by the user.
    // This ensures that multi-client / inter-empresa training sessions are evaluated as
    // 1 unified service delivery in "Por Servicios" mode, and companion OSIs (e.g. 3667, 3764
    // alongside 3658; 3726 alongside 3606) inherit the service certificates and documentation.
    const candidateCourseMap = new Map<string, IndicadorOsiRow[]>();
    for (const r of allRows) {
      if (!r.fechaEjecucion) continue;
      const dateKey = r.fechaEjecucion.slice(0, 10);
      const svcKey = (r.servicio || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "");
      if (!svcKey) continue;
      const key = `${dateKey}_${svcKey}`;
      const list = candidateCourseMap.get(key) || [];
      list.push(r);
      candidateCourseMap.set(key, list);
    }

    for (const [, group] of candidateCourseMap.entries()) {
      if (group.length <= 1) continue;
      // Respect manual decisions: if any member already has an explicit reference, do not override
      const alreadyLinked = group.some(
        (m) => m.osiReferenciaId != null || m.nroOsiReferencia != null || m.isChildService
      );
      if (alreadyLinked) continue;

      // Select representative parent OSI: prefer the one that already has certificates emitted,
      // then the one with uploads, then lowest osiId
      const sorted = [...group].sort((a, b) => {
        const aCert = a.fechaEmision ? 1 : 0;
        const bCert = b.fechaEmision ? 1 : 0;
        if (aCert !== bCert) return bCert - aCert;
        const aUp = a.soportesCompletos ? 1 : 0;
        const bUp = b.soportesCompletos ? 1 : 0;
        if (aUp !== bUp) return bUp - aUp;
        return a.osiId - b.osiId;
      });

      const parent = sorted[0];
      const children = sorted.slice(1);

      for (const child of children) {
        child.osiReferenciaId = parent.osiId;
        child.nroOsiReferencia = parent.nroOsi;
        child.emitidoEnOtraOsi = true;
      }
    }

    // Map each child OSI to its root parent OSI
    const getRootParentId = (id: number, visited = new Set<number>()): number => {
      if (visited.has(id)) return id;
      visited.add(id);
      const row = rowById.get(id);
      if (!row) return id;
      const refId =
        row.osiReferenciaId ??
        (row.nroOsiReferencia ? rowByNro.get(row.nroOsiReferencia.trim().toLowerCase())?.osiId : null);
      if (refId && refId !== id && rowById.has(refId)) {
        return getRootParentId(refId, visited);
      }
      return id;
    };

    // Group children by their root parent OSI
    const childrenByParentId = new Map<number, IndicadorOsiRow[]>();
    for (const r of allRows) {
      const rootParentId = getRootParentId(r.osiId);
      if (rootParentId !== r.osiId) {
        r.isChildService = true;
        r.parentOsiId = rootParentId;
        const list = childrenByParentId.get(rootParentId) || [];
        list.push(r);
        childrenByParentId.set(rootParentId, list);
      }
    }

    // If multiple OSIs in allRows reference an external parent not in allRows,
    // designate the first one as the local primary representative for this period.
    const externalParentMap = new Map<number | string, IndicadorOsiRow[]>();
    for (const r of allRows) {
      if (r.osiReferenciaId && !rowById.has(r.osiReferenciaId)) {
        const list = externalParentMap.get(r.osiReferenciaId) || [];
        list.push(r);
        externalParentMap.set(r.osiReferenciaId, list);
      }
    }
    for (const [, extMembers] of externalParentMap.entries()) {
      if (extMembers.length > 1) {
        const localParent = extMembers[0];
        const localChildren = extMembers.slice(1);
        localParent.isParentService = true;
        localParent.childOsis = localChildren;
        localParent.groupOsiCount = extMembers.length;
        localParent.groupNroOsis = extMembers.map((m) => m.nroOsi).filter(Boolean);
        for (const child of localChildren) {
          child.isChildService = true;
          child.parentOsiId = localParent.osiId;
          child.parentNroOsi = localParent.nroOsi;
          child.groupOsiCount = extMembers.length;
          child.groupNroOsis = localParent.groupNroOsis;
        }
      }
    }

    // Configure parent rows and synchronize collective service dates/status
    for (const [parentId, children] of childrenByParentId.entries()) {
      const parentRow = rowById.get(parentId);
      if (!parentRow) continue;

      parentRow.isParentService = true;
      parentRow.childOsis = children;
      const allMembers = [parentRow, ...children];
      const groupCount = allMembers.length;
      const allNros = allMembers.map((m) => m.nroOsi).filter(Boolean);

      parentRow.groupOsiCount = groupCount;
      parentRow.groupNroOsis = allNros;

      // Group collective dates:
      // 1. Emission date: use parent's emission date, or earliest/any emission date in the group
      let groupFechaEmision = parentRow.fechaEmision;
      let groupFuenteEmision = parentRow.fuenteEmision;
      if (!groupFechaEmision) {
        for (const child of children) {
          if (child.fechaEmision) {
            groupFechaEmision = child.fechaEmision;
            groupFuenteEmision = child.fuenteEmision;
            break;
          }
        }
      }

      // 2. Execution date: if parent has adjusted execution date, keep it;
      // otherwise take the latest execution date across all executed sessions in the group
      let groupFechaEjecucion = parentRow.fechaEjecucion;
      let groupFuenteEjecucion = parentRow.fuenteEjecucion;
      const anyEjecutada = allMembers.some((m) => m.isEjecutada);

      if (!parentRow.fechaEjecucionAjustada) {
        const execDates = allMembers
          .map((m) => m.fechaEjecucion)
          .filter((d): d is string => Boolean(d))
          .sort();
        if (execDates.length > 0) {
          groupFechaEjecucion = execDates[execDates.length - 1]; // latest execution date
        }
      }

      // 3. Collective SLA evaluation (dentro, fuera, pendiente, pendiente_ejecucion, programada)
      let groupDiasHabiles: number | null = null;
      let groupEstado: IndicadorEstado;
      let groupBrechaDias: number | null = null;
      let groupSospechoso = false;

      if (!groupFechaEjecucion) {
        groupEstado = "no_aplica";
      } else {
        const execDate = parseDate(groupFechaEjecucion);
        if (execDate > nowDate) {
          groupEstado = "programada";
        } else if (!groupFechaEmision) {
          if (!anyEjecutada) {
            groupEstado = "pendiente_ejecucion";
            groupBrechaDias = null;
          } else {
            groupEstado = "pendiente";
            groupBrechaDias =
              businessDaysInclusive(execDate, nowDate, holidays) - PLAZO_BUSINESS_DAYS;
          }
        } else {
          const certDate = parseDate(groupFechaEmision);
          groupDiasHabiles = businessDaysInclusive(execDate, certDate, holidays);

          if (certDate < execDate) {
            groupDiasHabiles = 0;
            groupEstado = "dentro";
            groupSospechoso = true;
          } else if (groupDiasHabiles <= PLAZO_BUSINESS_DAYS) {
            groupEstado = "dentro";
          } else {
            groupEstado = "fuera";
            groupBrechaDias = groupDiasHabiles - PLAZO_BUSINESS_DAYS;
          }

          if (groupDiasHabiles > SOSPECHOSO_DIAS) {
            groupSospechoso = true;
          }
        }
      }

      // 4. Synchronize facilitator uploads & bottleneck attribution
      let groupFechaCargaSoportes = parentRow.fechaCargaSoportes;
      let groupDiasCargaFacilitador = parentRow.diasCargaFacilitador;
      let groupSoportesCompletos = parentRow.soportesCompletos;
      let groupAtribucionDemora = parentRow.atribucionDemora;
      let groupAtribucionDetalle = parentRow.atribucionDetalle;

      const completeMember = allMembers.find((m) => m.soportesCompletos);
      if (completeMember) {
        groupSoportesCompletos = true;
        groupFechaCargaSoportes = completeMember.fechaCargaSoportes;
        groupDiasCargaFacilitador = completeMember.diasCargaFacilitador;
      } else {
        const uploadMember = allMembers.find((m) => m.fechaCargaSoportes);
        if (uploadMember) {
          groupFechaCargaSoportes = uploadMember.fechaCargaSoportes;
          groupDiasCargaFacilitador = uploadMember.diasCargaFacilitador;
        }
      }

      if (groupEstado === "fuera") {
        if (groupDiasCargaFacilitador != null && groupDiasCargaFacilitador > PLAZO_BUSINESS_DAYS) {
          groupAtribucionDemora = "demora_facilitador";
          groupAtribucionDetalle = `Facilitador remitió soportes con retraso (${groupDiasCargaFacilitador} días hábiles tras ejecución; plazo: ${PLAZO_BUSINESS_DAYS}d)`;
        } else {
          groupAtribucionDemora = "en_gestion";
          groupAtribucionDetalle =
            groupDiasCargaFacilitador != null
              ? `Soportes recibidos en plazo (${groupDiasCargaFacilitador}d). En trámite interno de emisión`
              : "Certificados emitidos. En trámite interno de emisión";
        }
      } else if (groupEstado === "pendiente" && (groupBrechaDias ?? 0) > 0) {
        if (!groupSoportesCompletos) {
          groupAtribucionDemora = "demora_facilitador";
          groupAtribucionDetalle = "En espera de entrega completa de soportes por el facilitador para emitir";
        } else if (groupDiasCargaFacilitador != null && groupDiasCargaFacilitador > PLAZO_BUSINESS_DAYS) {
          groupAtribucionDemora = "demora_facilitador";
          groupAtribucionDetalle = `Facilitador remitió soportes con demora (${groupDiasCargaFacilitador}d tras ejecución). En trámite interno de emisión`;
        } else {
          groupAtribucionDemora = "en_gestion";
          groupAtribucionDetalle = "Soportes recibidos. En trámite interno de emisión";
        }
      } else {
        groupAtribucionDemora = null;
        groupAtribucionDetalle = null;
      }

      // Assign synchronized values to parent and all children
      parentRow.fechaEjecucion = groupFechaEjecucion;
      parentRow.fuenteEjecucion = groupFuenteEjecucion;
      parentRow.fechaEmision = groupFechaEmision;
      parentRow.fuenteEmision = groupFuenteEmision;
      parentRow.isEjecutada = anyEjecutada;
      parentRow.diasHabiles = groupDiasHabiles;
      parentRow.estado = groupEstado;
      parentRow.brechaDias = groupBrechaDias;
      parentRow.sospechoso = groupSospechoso;
      parentRow.fechaCargaSoportes = groupFechaCargaSoportes;
      parentRow.diasCargaFacilitador = groupDiasCargaFacilitador;
      parentRow.soportesCompletos = groupSoportesCompletos;
      parentRow.atribucionDemora = groupAtribucionDemora;
      parentRow.atribucionDetalle = groupAtribucionDetalle;

      for (const child of children) {
        child.parentNroOsi = parentRow.nroOsi;
        child.groupOsiCount = groupCount;
        child.groupNroOsis = allNros;
        child.fechaEjecucion = groupFechaEjecucion;
        child.fuenteEjecucion = groupFuenteEjecucion;
        child.fechaEmision = groupFechaEmision;
        child.fuenteEmision = groupFuenteEmision;
        child.isEjecutada = anyEjecutada;
        child.diasHabiles = groupDiasHabiles;
        child.estado = groupEstado;
        child.brechaDias = groupBrechaDias;
        child.sospechoso = groupSospechoso;
        child.fechaCargaSoportes = groupFechaCargaSoportes;
        child.diasCargaFacilitador = groupDiasCargaFacilitador;
        child.soportesCompletos = groupSoportesCompletos;
        child.atribucionDemora = groupAtribucionDemora;
        child.atribucionDetalle = groupAtribucionDetalle;
      }
    }

    // Apply post-fetch filters
    let rows = allRows;

    // Date filters on fechaEjecucion (computed, not a DB column on the view).
    // Use parseDate for consistent timezone handling — fechaEjecucion is
    // always a date-only string, and parseDate handles it as local midnight.
    // When date bounds are supplied (e.g. monthly view), exclude rows with
    // no execution date (no_aplica) so they don't pollute the period view.
    if (filters.fechaFrom) {
      const fromStart = parseDate(filters.fechaFrom);
      rows = rows.filter(
        (r) => r.fechaEjecucion != null && parseDate(r.fechaEjecucion) >= fromStart,
      );
    }
    if (filters.fechaTo) {
      // End of day: parse the date and set to 23:59:59 local
      const toEnd = parseDate(filters.fechaTo);
      toEnd.setHours(23, 59, 59, 999);
      rows = rows.filter(
        (r) => r.fechaEjecucion != null && parseDate(r.fechaEjecucion) <= toEnd,
      );
    }

    if (filters.facilitadorId) {
      const fid = parseInt(filters.facilitadorId, 10);
      rows = rows.filter((r) => facilitadorIdByOsi.get(r.osiId) === fid);
    }
    if (filters.soloIncumplimientos) {
      rows = rows.filter(
        (r) =>
          r.estado === "fuera" ||
          (r.estado === "pendiente" && (r.brechaDias ?? 0) > 0),
      );
    }

    // 5. Aggregates
    // Key rule for 72h SLA: Multiple OSIs that belong to 1 actual service are evaluated
    // as ONE single service unit. Secondary/child OSIs are linked under their primary OSI
    // and must not multiply breaches, delays, or denominator counts in the KPI indicators.
    const serviceRows = rows.filter((r) => !r.isChildService);
    const evaluadas = serviceRows.filter((r) => r.estado === "dentro" || r.estado === "fuera");
    const dentro = evaluadas.filter((r) => r.estado === "dentro").length;
    const fuera = evaluadas.filter((r) => r.estado === "fuera").length;
    const pendientes = serviceRows.filter((r) => r.estado === "pendiente");
    const pendientesEjecucion = serviceRows.filter((r) => r.estado === "pendiente_ejecucion").length;
    const programadas = serviceRows.filter((r) => r.estado === "programada").length;
    const noAplica = serviceRows.filter((r) => r.estado === "no_aplica").length;

    // Pending in risk: already past the 72h plazo and still not issued, ONLY among
    // services where the training was actually executed (delay in issuance).
    const enRiesgo = pendientes.filter((r) => (r.brechaDias ?? -Infinity) > 0).length;

    // Evaluated services for 72h compliance = on-time (dentro) + late (fuera) + overdue pending with executed service (enRiesgo).
    const totalEvaluadas = dentro + fuera + enRiesgo;

    const diasVals = evaluadas
      .map((r) => r.diasHabiles)
      .filter((v): v is number => v != null);
    const avgDias = diasVals.length
      ? Math.round((diasVals.reduce((a, b) => a + b, 0) / diasVals.length) * 10) / 10
      : null;
    const maxDias = diasVals.length ? Math.max(...diasVals) : null;
    const minDias = diasVals.length ? Math.min(...diasVals) : null;
    const maxRow = evaluadas.find((r) => r.diasHabiles === maxDias);
    const pct =
      totalEvaluadas > 0
        ? Math.round((dentro / totalEvaluadas) * 1000) / 10
        : null;

    const totalOsisAgrupadas = rows.filter(
      (r) => r.isChildService || (r.isParentService && (r.childOsis?.length ?? 0) > 0)
    ).length;
    const totalGrupos = rows.filter(
      (r) => r.isParentService && (r.childOsis?.length ?? 0) > 0
    ).length;

    const demoraFacilitadorCount = serviceRows.filter(
      (r) =>
        (r.estado === "fuera" || (r.estado === "pendiente" && (r.brechaDias ?? 0) > 0)) &&
        r.atribucionDemora === "demora_facilitador"
    ).length;

    // Detect potential ungrouped multi-OSI services (taking place same day and same course topic, including open courses across clients)
    const candidateMap = new Map<string, IndicadorOsiRow[]>();
    for (const r of serviceRows) {
      const dateKey = r.fechaEjecucion?.slice(0, 10) || "";
      if (!dateKey) continue;
      const svcKey = (r.servicio || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "");
      if (!svcKey) continue;
      const key = `${dateKey}_${svcKey}`;
      const list = candidateMap.get(key) || [];
      list.push(r);
      candidateMap.set(key, list);
    }

    let potentialDuplicateGroupsCount = 0;
    let potentialDuplicateOsisCount = 0;

    for (const [, group] of candidateMap.entries()) {
      if (group.length > 1) {
        potentialDuplicateGroupsCount++;
        potentialDuplicateOsisCount += group.length;
        for (const item of group) {
          item.isPotentialDuplicate = true;
          item.potentialDuplicateWith = group
            .filter((o) => o.osiId !== item.osiId)
            .map((o) => o.nroOsi);
        }
      }
    }

    const aggregates: IndicadoresAggregates = {
      totalOsis: rows.length,
      totalServicios: serviceRows.length,
      totalEvaluadas,
      dentro72: dentro,
      fuera72: fuera,
      pendientes: pendientes.length,
      pendientesEjecucion,
      programadas,
      noAplica,
      pctCumplimiento: pct,
      avgDias,
      maxDias,
      maxDiasOsi: maxRow?.nroOsi ?? null,
      minDias,
      enRiesgoPendientes: enRiesgo,
      totalOsisAgrupadas,
      totalGrupos,
      demoraFacilitadorCount,
      potentialDuplicateGroupsCount,
      potentialDuplicateOsisCount,
    };

    return { data: { rows, aggregates }, error: null };
  } catch (err) {
    console.error("Unexpected error in getIndicadoresCertificados72h:", err);
    return {
      data: null,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

// Filter options: OSIs (for the multi-select), empresas, facilitadores, estados
const getCachedIndicadoresFilterOptions = cache(
  async (): Promise<IndicadoresFilterOptions> => {
    const supabase = await createClient();

    const [
      { data: osis, error: osiErr },
      { data: empresas, error: empErr },
      { data: facilitadores, error: facErr },
      { data: states, error: stateErr },
    ] = await Promise.all([
      supabase
        .from("v_osi_formato_completo")
        .select("id_osi, nro_osi, nombre_empresa, servicio, tipo_servicio")
        .ilike("tipo_servicio", "%capacitacion%")
        .not("nro_osi", "ilike", "%PEN-%")
        .order("nro_osi", { ascending: false }),
      supabase
        .from("empresas")
        .select("id, razon_social")
        .eq("es_cliente", true)
        .order("razon_social", { ascending: true }),
      supabase
        .from("facilitadores")
        .select("id, nombre_apellido")
        .order("nombre_apellido", { ascending: true }),
      supabase
        .from("cat_estados_venezuela")
        .select("id, nombre_estado, capital_estado")
        .order("nombre_estado", { ascending: true }),
    ]);

    if (osiErr) console.error("Error fetching OSI options:", osiErr);
    if (empErr) console.error("Error fetching empresa options:", empErr);
    if (facErr) console.error("Error fetching facilitador options:", facErr);
    if (stateErr) console.error("Error fetching state options:", stateErr);

    const osiOptions: IndicadorOsiOption[] = (osis || []).map(
      (o: { id_osi: number; nro_osi: string | null; nombre_empresa: string | null; servicio: string | null }) => ({
        id: o.id_osi,
        nro_osi: o.nro_osi ?? "",
        nombre_empresa: o.nombre_empresa ?? null,
        servicio: o.servicio ?? null,
      }),
    );

    return {
      osis: osiOptions,
      empresas: (empresas || []).map(
        (e: { id: number; razon_social: string }) => ({
          id: e.id,
          razon_social: e.razon_social,
        }),
      ),
      facilitadores: (facilitadores || []).map(
        (f: { id: number; nombre_apellido: string }) => ({
          id: f.id,
          nombre_apellido: f.nombre_apellido,
        }),
      ),
      estados: (states || []).map(
        (s: { id: number | string; nombre_estado: string; capital_estado: string | null }) => ({
          id: Number(s.id),
          nombre_estado: s.nombre_estado,
          capital_estado: s.capital_estado,
        }),
      ),
    };
  },
);

export async function getIndicadoresFilterOptionsAction(): Promise<IndicadoresFilterOptions> {
  return await getCachedIndicadoresFilterOptions();
}
