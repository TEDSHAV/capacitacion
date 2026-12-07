"use server";

import { createClient } from "@/utils/supabase/server";
import type {
  GestionMesIndicadores,
  GestionMensualResponse,
  IndicadoresGestionFilters,
  OsiCarryRow,
  IndicadorOsiItem,
} from "@/types";
import { OSI_ESTATUS } from "@/lib/sync/sync-osi-estatus";
import { parseDate, toDateStr } from "@/lib/business-days";
import { isMesTracked, trackedMonthIndicesForYear, INDICADORES_START_YEAR } from "@/lib/indicadores-cutoff";

// Supabase caps un-ranged selects at 1000 rows, so every fetch here pages
// explicitly. 50 pages = 50,000 rows, enough headroom for a full year while
// still bounding a runaway loop.
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

// `.in()` lists are serialized into the query string, so large id arrays are
// split into chunks to stay well under URL length limits.
const IN_CHUNK_SIZE = 300;

const MONTH_LABELS = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

const ESTATUS_LABELS: Record<number, string> = {
  [OSI_ESTATUS.PENDIENTE]: "Pendiente",
  [OSI_ESTATUS.EN_PROCESO]: "En proceso",
  [OSI_ESTATUS.EJECUTADO]: "Ejecutado",
  [OSI_ESTATUS.NO_EJECUTADA]: "No ejecutada",
  [OSI_ESTATUS.REAGENDADO]: "Reagendada",
};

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
      console.error(`[indicadores-gestion] Error fetching ${label} page ${page}:`, error);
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

/** "YYYY-MM" month key for a date-only string or timestamp, null if unusable. */
function monthKey(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const d = parseDate(dateStr);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function yearOf(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const d = parseDate(dateStr);
  if (isNaN(d.getTime())) return null;
  return d.getFullYear();
}

function emptyBucket(mes: string, label: string): GestionMesIndicadores {
  return {
    mes,
    label,
    osisRecibidas: 0,
    osisEjecutadasMes: 0,
    osisArrastradas: 0,
    osisPendientesProximosMeses: 0,
    osisRecibidasMesesPosteriores: 0,
    osisEjecutadasEnSuMes: 0,
    osisPendientes: 0,
    osisPendientesVencidas: 0,
    osisPendientesProximoMes: 0,
    osisRezagadasEjecutadas: 0,
    osisEjecutadasOtroMes: 0,
    osisPlanificadas: 0,
    participantesPlanificados: 0,
    participantesLista: 0,
    certificados: 0,
    pvc: 0,
    certificadosEmitidos: 0,
    pvcEmitidos: 0,
  };
}

type OsiRow = {
  id_osi: number | null;
  nro_osi: string | null;
  servicio: string | null;
  fecha_emision: string | null;
  fecha_inicio_real: string | null;
  fecha_fin_real: string | null;
  participantes_ejecucion: number | null;
  participantes_max_solped: number | null;
  id_empresa: number | null;
  id_estatus: number | null;
  nombre_empresa: string | null;
};

type SesionRow = {
  id_osi: number;
  nro_sesion: number | null;
  fecha: string | null;
  fecha_ejecutada: string | null;
  fecha_reagendada: string | null;
};

type SesionAgg = {
  minFecha: string | null;
  maxFecha: string | null;
  maxReagendada: string | null;
  lastUnexecutedFecha: string | null;
  total: number;
  ejecutadas: number;
  maxEjecutada: string | null;
  minEjecutada: string | null;
  sessions: Array<{
    nro_sesion: number;
    fecha: string | null;
    fecha_ejecutada: string | null;
    fecha_reagendada: string | null;
  }>;
};

const SHORT_MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function fmtMesLabel(mesKey: string): string {
  const [y, m] = mesKey.split("-");
  const idx = parseInt(m, 10) - 1;
  return `${SHORT_MONTHS[idx] ?? m} ${y.slice(2)}`;
}

function fmtDayMonth(dateStr: string): string {
  return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`;
}

/**
 * Derive an automatic clarifying observation for an OSI's execution/carry state
 * so users reviewing Desglose can distinguish:
 *  1) Partial execution with missing execution date(s) on remaining session(s)
 *  2) Legitimate multi-month planned courses executed on schedule (not delayed)
 *  3) Partial execution split across months (e.g. 1/2 in Nov, 1/2 in Dec)
 *  4) Rescheduled across month boundary
 */
function buildOsiObservacion(agg: SesionAgg | undefined): {
  observacion: string | null;
  observacionTipo: IndicadorOsiItem["observacionTipo"];
} {
  if (!agg || agg.total <= 0) return { observacion: null, observacionTipo: null };

  const { total, ejecutadas, minFecha, maxFecha, sessions } = agg;
  const isMultiMonthPlanned =
    total > 1 &&
    minFecha != null &&
    maxFecha != null &&
    minFecha.slice(0, 7) !== maxFecha.slice(0, 7);

  // 1. Partial execution where some sessions have fecha_ejecutada and others don't
  if (ejecutadas > 0 && ejecutadas < total) {
    const missingCount = total - ejecutadas;
    const executedOnTime = sessions
      .filter((s) => s.fecha_ejecutada)
      .every((s) => {
        const ref = s.fecha_reagendada || s.fecha;
        return ref ? s.fecha_ejecutada! <= ref : true;
      });
    const execDates = sessions
      .filter((s) => s.fecha_ejecutada)
      .map((s) => fmtDayMonth(s.fecha_ejecutada!));
    const datePreview = execDates.length > 0 && execDates.length <= 2 ? ` (${execDates.join(", ")})` : "";
    const statusLabel = executedOnTime ? "programadas" : "ejecutadas";
    return {
      observacion: `${ejecutadas}/${total} ses. ${statusLabel}${datePreview}; ${missingCount} ses. sin fecha de ejecución`,
      observacionTipo: "parcial_sin_fecha",
    };
  }

  // 2. Legitimate multi-month planned course (e.g. Oct → Nov)
  if (isMultiMonthPlanned) {
    const span = `${fmtMesLabel(minFecha!.slice(0, 7))} → ${fmtMesLabel(maxFecha!.slice(0, 7))}`;
    if (ejecutadas === total) {
      const allOnTime = sessions.every(
        (s) => s.fecha_ejecutada && s.fecha && s.fecha_ejecutada <= s.fecha && !s.fecha_reagendada,
      );
      if (allOnTime) {
        return {
          observacion: `Multi-mes programado (${span}), ejecutado según lo programado (sin atraso)`,
          observacionTipo: "multi_mes_pauta",
        };
      }
    } else if (ejecutadas === 0) {
      return {
        observacion: `Multi-mes programado (${total} ses. ${span})`,
        observacionTipo: "multi_mes_pauta",
      };
    }
  }

  // 3. All sessions executed, split across different months (e.g. 1/2 in Nov, 1/2 in Dec)
  if (ejecutadas > 1) {
    const countsByMes = new Map<string, number>();
    for (const s of sessions) {
      if (!s.fecha_ejecutada) continue;
      const mk = s.fecha_ejecutada.slice(0, 7);
      countsByMes.set(mk, (countsByMes.get(mk) ?? 0) + 1);
    }
    if (countsByMes.size > 1) {
      const parts = Array.from(countsByMes.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, cnt]) => `${cnt}/${total} ses. en ${fmtMesLabel(mk)}`);
      return {
        observacion: `Sesiones del mes anterior: ${parts.join(", ")}`,
        observacionTipo: "sesiones_en_meses",
      };
    }
  }

  // 4. Rescheduled into a later month
  if (agg.maxReagendada && minFecha && agg.maxReagendada.slice(0, 7) > minFecha.slice(0, 7)) {
    return {
      observacion: `Reagendada de ${fmtMesLabel(minFecha.slice(0, 7))} → ${fmtMesLabel(agg.maxReagendada.slice(0, 7))}`,
      observacionTipo: "reagendada",
    };
  }

  return { observacion: null, observacionTipo: null };
}

/**
 * Monthly management indicators for the capacitacion pipeline.
 *
 * Scope is the same as every other screen in the module: only capacitacion
 * OSIs, excluding provisional `PEN-` numbers.
 *
 * OSIs are fetched for ALL years (not just `filters.year`) because an OSI
 * planned in a previous year can still be executed inside the selected year
 * — that's exactly what `osisRezagadasEjecutadas` measures. Certificates and
 * carnets follow their OSI's execution month; the separate "emitidos"
 * counters (by issuance date) are queried against the selected year only.
 */
export async function getIndicadoresGestionMensual(
  filters: IndicadoresGestionFilters,
): Promise<{ data: GestionMensualResponse | null; error: string | null }> {
  try {
    const supabase = await createClient();
    const { year } = filters;
    const todayStr = toDateStr(new Date());

    // ── 1 & 2. OSIs + optional Facilitador filter in parallel ────────────
    const [osis, assigned] = await Promise.all([
      fetchAllPages<OsiRow>((from, to) => {
        let q = supabase
          .from("v_osi_formato_completo")
          .select(
            "id_osi, nro_osi, servicio, fecha_emision, fecha_inicio_real, fecha_fin_real, participantes_ejecucion, participantes_max_solped, id_empresa, id_estatus, nombre_empresa",
          )
          .ilike("tipo_servicio", "%capacitacion%")
          .not("nro_osi", "ilike", "%PEN-%");
        if (filters.empresaId) q = q.eq("id_empresa", filters.empresaId);
        if (filters.estadoId)
          q = q.eq("id_estado_direccion_ejecucion_efectiva", filters.estadoId);
        return q.order("id_osi", { ascending: true }).range(from, to);
      }, "v_osi_formato_completo"),
      filters.facilitadorId
        ? fetchAllPages<{ osi_id: number }>(
            (from, to) =>
              supabase
                .from("facilitador_osi_assignments")
                .select("osi_id")
                .eq("facilitador_id", parseInt(filters.facilitadorId!, 10))
                .eq("is_active", true)
                .order("id", { ascending: true })
                .range(from, to),
            "facilitador_osi_assignments",
          )
        : Promise.resolve(null),
    ]);

    let osiRows = osis;
    if (assigned) {
      const assignedIds = new Set(assigned.map((a) => a.osi_id));
      osiRows = osiRows.filter((o) => o.id_osi != null && assignedIds.has(o.id_osi));
    }

    const osiIds = osiRows
      .map((o) => o.id_osi)
      .filter((v): v is number => v != null);

    // ── 3 & 4a. Sessions + ejecucion_osi in parallel ─────────────────────
    const [sesiones, ejecucionRows] = await Promise.all([
      fetchChunkedIn<SesionRow>(
        osiIds,
        (chunk, from, to) =>
          supabase
            .from("osi_sesion")
            .select("id_osi, nro_sesion, fecha, fecha_ejecutada, fecha_reagendada")
            .in("id_osi", chunk)
            .order("nro_sesion", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "osi_sesion",
      ),
      fetchChunkedIn<{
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
      ),
    ]);

    const aggByOsi = new Map<number, SesionAgg>();
    for (const s of sesiones) {
      const agg =
        aggByOsi.get(s.id_osi) ??
        { minFecha: null, maxFecha: null, maxReagendada: null, lastUnexecutedFecha: null, total: 0, ejecutadas: 0, maxEjecutada: null, minEjecutada: null, sessions: [] };
      agg.total += 1;
      agg.sessions.push({
        nro_sesion: s.nro_sesion ?? agg.total,
        fecha: s.fecha,
        fecha_ejecutada: s.fecha_ejecutada,
        fecha_reagendada: s.fecha_reagendada,
      });
      if (s.fecha) {
        if (!agg.minFecha || s.fecha < agg.minFecha) agg.minFecha = s.fecha;
        if (!agg.maxFecha || s.fecha > agg.maxFecha) agg.maxFecha = s.fecha;
      }
      if (s.fecha_reagendada) {
        if (!agg.maxReagendada || s.fecha_reagendada > agg.maxReagendada) {
          agg.maxReagendada = s.fecha_reagendada;
        }
      }
      if (s.fecha_ejecutada) {
        agg.ejecutadas += 1;
        if (!agg.maxEjecutada || s.fecha_ejecutada > agg.maxEjecutada) {
          agg.maxEjecutada = s.fecha_ejecutada;
        }
        if (!agg.minEjecutada || s.fecha_ejecutada < agg.minEjecutada) {
          agg.minEjecutada = s.fecha_ejecutada;
        }
      } else if (s.fecha) {
        if (!agg.lastUnexecutedFecha || s.fecha > agg.lastUnexecutedFecha) {
          agg.lastUnexecutedFecha = s.fecha;
        }
      }
      aggByOsi.set(s.id_osi, agg);
    }

    // ── 4b. Certified participants & carnets per OSI ─────────────────────
    const numericOsiByOsiId = new Map<number, number>();
    for (const e of ejecucionRows) {
      const seq = e.nro_osi_secuencial;
      if (seq != null) {
        const n = typeof seq === "number" ? seq : parseInt(String(seq), 10);
        if (Number.isFinite(n)) numericOsiByOsiId.set(e.id, n);
      }
    }
    const numericOsis = Array.from(new Set(numericOsiByOsiId.values()));

    const osiIdByNumeric = new Map<number, number>();
    for (const [osiId, num] of numericOsiByOsiId) {
      osiIdByNumeric.set(num, osiId);
    }

    // osiId → raw count of certificates issued for that OSI (not distinct
    // participants — the user doesn't care about uniqueness, just how many
    // certificates were issued = how many people attended).
    const certCountByOsi = new Map<number, number>();
    const certOsiIdMap = new Map<number, number>();
    {
      const certRows = await fetchChunkedIn<{
        id: number;
        nro_osi: number | null;
        id_participante: number | null;
      }>(
        numericOsis,
        (chunk, from, to) =>
          supabase
            .from("certificados")
            .select("id, nro_osi, id_participante")
            .eq("is_active", true)
            .in("nro_osi", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "certificados (by nro_osi)",
      );

      for (const c of certRows) {
        if (c.nro_osi == null || c.id_participante == null) continue;
        const osiId = osiIdByNumeric.get(c.nro_osi);
        if (osiId == null) continue;
        certCountByOsi.set(osiId, (certCountByOsi.get(osiId) ?? 0) + 1);
        certOsiIdMap.set(c.id, osiId);
      }
    }

    // osiId → carnets linked to that OSI's certificates (any issue date), so
    // carnets follow the OSI's execution month just like certificates do.
    const carnetCountByOsi = new Map<number, number>();
    {
      const carnetRows = await fetchChunkedIn<{ id: number; id_certificado: number | null }>(
        Array.from(certOsiIdMap.keys()),
        (chunk, from, to) =>
          supabase
            .from("carnets")
            .select("id, id_certificado")
            .eq("is_active", true)
            .in("id_certificado", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        "carnets (by id_certificado)",
      );
      for (const c of carnetRows) {
        const osiId = c.id_certificado != null ? certOsiIdMap.get(c.id_certificado) : undefined;
        if (osiId != null) carnetCountByOsi.set(osiId, (carnetCountByOsi.get(osiId) ?? 0) + 1);
      }
    }

    // ── 5. Buckets & Metric OSI Details ──────────────────────────────────
    // Only build buckets for tracked months. The seguimiento system went
    // live in Ago 2026; months before that have no reliable session data, so
    // they're hidden entirely (matrix columns, carry panel, facilitadores).
    const buckets = new Map<string, GestionMesIndicadores>();
    const meses: GestionMesIndicadores[] = [];
    const yearSuffix = String(year).slice(2);
    for (const i of trackedMonthIndicesForYear(year)) {
      const key = `${year}-${String(i + 1).padStart(2, "0")}`;
      const bucket = emptyBucket(key, `${MONTH_LABELS[i]} ${yearSuffix}`);
      buckets.set(key, bucket);
      meses.push(bucket);
    }
    const yearsSet = new Set<number>([year]);
    const osisList: OsiCarryRow[] = [];
    const metricOsis: Record<string, IndicadorOsiItem[]> = {};

    function addOsiToMetric(metricKey: string, mesKey: string, o: OsiRow) {
      const osiId = o.id_osi;
      if (osiId == null) return;
      const agg = aggByOsi.get(osiId);
      // For multi-session OSIs with pending execution, show the date of the
      // session not marked as executed (last unexecuted session date).
      const fechaPlanificadaDisplay =
        agg && agg.ejecutadas < agg.total && agg.lastUnexecutedFecha
          ? agg.lastUnexecutedFecha
          : (agg?.minFecha ?? o.fecha_inicio_real);
      let fechaEjecucionFinal: string | null = null;
      if (agg && agg.total > 0) {
        if (agg.ejecutadas === agg.total) fechaEjecucionFinal = agg.maxEjecutada;
      } else if (o.id_estatus === OSI_ESTATUS.EJECUTADO) {
        fechaEjecucionFinal = o.fecha_fin_real;
      }

      const isCertMetric = metricKey === "certificadosEmitidos";
      const isPvcMetric = metricKey === "pvcEmitidos";

      const { observacion, observacionTipo } = buildOsiObservacion(agg);

      const baseItem: IndicadorOsiItem = {
        id: osiId,
        nroOsi: o.nro_osi ?? `OSI-${osiId}`,
        empresa: o.nombre_empresa?.trim() || "—",
        servicio: o.servicio?.trim() || "—",
        fechaEmision: o.fecha_emision,
        fechaPlanificada: fechaPlanificadaDisplay,
        fechaReagendada: agg?.maxReagendada ?? null,
        fechaEjecutada: fechaEjecucionFinal,
        participantesPlanificados: o.participantes_ejecucion ?? o.participantes_max_solped ?? 0,
        participantesCertificados: certCountByOsi.get(osiId) ?? 0,
        certificadosCount: isCertMetric ? 1 : (certCountByOsi.get(osiId) ?? 0),
        carnetsCount: isPvcMetric ? 1 : (carnetCountByOsi.get(osiId) ?? 0),
        estatus: o.id_estatus != null ? ESTATUS_LABELS[o.id_estatus] ?? String(o.id_estatus) : "—",
        sesionesTotal: agg?.total ?? 0,
        sesionesEjecutadas: agg?.ejecutadas ?? 0,
        fechaPrimeraSesion: agg?.minFecha ?? null,
        fechaUltimaSesion: agg?.maxFecha ?? null,
        observacion,
        observacionTipo,
      };

      const registerInList = (listKey: string) => {
        if (!metricOsis[listKey]) metricOsis[listKey] = [];
        const existing = metricOsis[listKey].find((x) => x.id === baseItem.id);
        if (existing) {
          if (isCertMetric) existing.certificadosCount = (existing.certificadosCount || 0) + 1;
          if (isPvcMetric) existing.carnetsCount = (existing.carnetsCount || 0) + 1;
        } else {
          metricOsis[listKey].push({ ...baseItem });
        }
      };

      registerInList(`${metricKey}_${mesKey}`);
      registerInList(`${metricKey}_total`);
    }

    for (const o of osiRows) {
      const osiId = o.id_osi;
      if (osiId == null) continue;
      const agg = aggByOsi.get(osiId);

      // Planned month — earliest session date, fallback fecha_inicio_real
      const fechaPlanificadaInicio = agg?.minFecha ?? o.fecha_inicio_real;
      const mesPlanificado = monthKey(fechaPlanificadaInicio);
      const anioPlanificado = yearOf(fechaPlanificadaInicio);
      if (anioPlanificado != null) yearsSet.add(anioPlanificado);

      // Recibidas — by the OSI's own issue date
      const mesRecepcion = monthKey(o.fecha_emision);
      const anioRecepcion = yearOf(o.fecha_emision);
      if (anioRecepcion != null) yearsSet.add(anioRecepcion);
      if (mesRecepcion) {
        const b = buckets.get(mesRecepcion);
        if (b) {
          b.osisRecibidas += 1;
          addOsiToMetric("recibidas", mesRecepcion, o);

          if (mesPlanificado && mesPlanificado > mesRecepcion) {
            b.osisRecibidasMesesPosteriores += 1;
            addOsiToMetric("recibidasMesesPosteriores", mesRecepcion, o);
          }
        }
      }

      // Skip OSIs whose planned month predates the tracking cutoff (unless
      // unscheduled and received within the tracked period). Those legacy OSIs
      // weren't followed through this app, so counting them in tracked months
      // would be misleading.
      if (!isMesTracked(mesPlanificado) && !(!mesPlanificado && isMesTracked(mesRecepcion))) continue;

      // Execution date — only when EVERY session is marked as executed.
      // Legacy OSIs with no osi_sesion rows fall back to fecha_fin_real when
      // the OSI itself is flagged EJECUTADO.
      let fechaEjecucionFinal: string | null = null;
      if (agg && agg.total > 0) {
        if (agg.ejecutadas === agg.total) fechaEjecucionFinal = agg.maxEjecutada;
      } else if (o.id_estatus === OSI_ESTATUS.EJECUTADO) {
        fechaEjecucionFinal = o.fecha_fin_real;
      }
      const mesEjecucion = monthKey(fechaEjecucionFinal);
      // Month the OSI actually STARTED executing (first executed session).
      // Multi-month courses start on time but finish later; they shouldn't
      // be flagged as "rezagadas" just because their last session spills over.
      const mesInicioEjecucion = monthKey(agg?.minEjecutada ?? fechaEjecucionFinal);

      // Executed in the month (all OSIs completed in mesEjecucion, including carried-over)
      if (mesEjecucion) {
        const bExec = buckets.get(mesEjecucion);
        if (bExec) {
          bExec.osisEjecutadasMes += 1;
          addOsiToMetric("ejecutadasMes", mesEjecucion, o);
        }
      }

      // Per-month carry-in (arrastradas) and ending pending backlog (pendientesProximosMeses)
      for (const b of meses) {
        // Arrastradas del mes anterior: planned in an earlier tracked month and
        // not yet executed when month `b.mes` started.
        if (
          mesPlanificado != null &&
          isMesTracked(mesPlanificado) &&
          mesPlanificado < b.mes &&
          (mesEjecucion == null || mesEjecucion >= b.mes)
        ) {
          b.osisArrastradas += 1;
          addOsiToMetric("arrastradas", b.mes, o);
        }

        // Pendientes para próximos meses: OSIs originating in `b.mes`
        // (planned in `b.mes` or received in `b.mes`) that are still unexecuted at end of `b.mes`.
        // Excludes older backlog from prior months so this row isn't a cumulative total.
        const fromThisMonth =
          mesPlanificado === b.mes || mesRecepcion === b.mes;
        if (fromThisMonth && (mesEjecucion == null || mesEjecucion > b.mes)) {
          b.osisPendientesProximosMeses += 1;
          addOsiToMetric("pendientesProximosMeses", b.mes, o);
        }
      }

      if (mesPlanificado) {
        const b = buckets.get(mesPlanificado);
        if (b) {
          b.osisPlanificadas += 1;
          addOsiToMetric("planificadas", mesPlanificado, o);
          if (mesEjecucion === mesPlanificado) {
            b.osisEjecutadasEnSuMes += 1;
            addOsiToMetric("ejecutadasEnSuMes", mesPlanificado, o);
          } else {
            b.osisPendientesProximoMes += 1;
            addOsiToMetric("pendientesProximoMes", mesPlanificado, o);

            if (fechaEjecucionFinal) {
              b.osisEjecutadasOtroMes += 1;
              addOsiToMetric("ejecutadasOtroMes", mesPlanificado, o);
            } else {
              b.osisPendientes += 1;
              addOsiToMetric("pendientes", mesPlanificado, o);
              const ultimaPlanificada =
                agg?.maxFecha ?? o.fecha_inicio_real ?? o.fecha_fin_real ?? null;
              if (ultimaPlanificada && ultimaPlanificada < todayStr) {
                b.osisPendientesVencidas += 1;
                addOsiToMetric("pendientesVencidas", mesPlanificado, o);
              }
            }
          }
        }
      }

      // Participant metrics (planificados + certificados), certificates and
      // carnets are attributed to the OSI's EXECUTION month, not the planned
      // month nor the document issue date. This keeps every per-course column
      // describing the same population: OSIs executed in that month.
      // Pending OSIs (no execution date) don't contribute to these rows.
      if (mesEjecucion) {
        const b = buckets.get(mesEjecucion);
        if (b) {
          // Prefer participantes_ejecucion (execution-phase, most accurate),
          // fall back to participantes_max_solped (SOLPED/purchase request,
          // set earlier and more reliably populated), then 0.
          b.participantesPlanificados +=
            o.participantes_ejecucion ?? o.participantes_max_solped ?? 0;
          b.participantesLista += certCountByOsi.get(osiId) ?? 0;
          b.certificados += certCountByOsi.get(osiId) ?? 0;
          b.pvc += carnetCountByOsi.get(osiId) ?? 0;
          addOsiToMetric("participantesPlanificados", mesEjecucion, o);
          addOsiToMetric("participantesLista", mesEjecucion, o);
          if ((certCountByOsi.get(osiId) ?? 0) > 0) addOsiToMetric("certificados", mesEjecucion, o);
          if ((carnetCountByOsi.get(osiId) ?? 0) > 0) addOsiToMetric("pvc", mesEjecucion, o);
        }
      }

      // Rezagadas: planned in an earlier month, and execution STARTED after
      // that month. Multi-month courses that began on schedule are excluded.
      // Month keys are zero-padded "YYYY-MM", so string comparison is a
      // valid chronological comparison across years.
      if (
        mesEjecucion &&
        mesPlanificado &&
        mesPlanificado < mesEjecucion &&
        mesInicioEjecucion != null &&
        mesInicioEjecucion > mesPlanificado
      ) {
        const b = buckets.get(mesEjecucion);
        if (b) {
          b.osisRezagadasEjecutadas += 1;
          addOsiToMetric("rezagadas", mesEjecucion, o);
        }
      }

      // Carry-over detail: include OSIs planned in the selected year, OR
      // planned in earlier years but still open (mesEjecucion null or >= year).
      // This allows cross-year carry to be visible (e.g., Dic 2026 OSI dragging
      // into Ene 2027). The panel filters by selectedMes at the client.
      if (mesPlanificado) {
        const anioPlanificado = yearOf(fechaPlanificadaInicio);
        const anioEjecucion = mesEjecucion ? yearOf(mesEjecucion) : null;
        const isInSelectedYear = anioPlanificado === year;
        const isStillOpenInYear =
          anioPlanificado != null &&
          anioPlanificado < year &&
          (mesEjecucion == null || (anioEjecucion != null && anioEjecucion >= year));

        if (isInSelectedYear || isStillOpenInYear) {
          const ultimaPlanificada =
            agg?.maxFecha ?? o.fecha_inicio_real ?? o.fecha_fin_real ?? null;
          osisList.push({
            id: osiId,
            nroOsi: o.nro_osi ?? "—",
            empresa: o.nombre_empresa?.trim() || null,
            mesPlanificado,
            mesEjecucion: mesEjecucion,
            mesInicioEjecucion,
            ultimaFechaPlanificada: ultimaPlanificada,
            fechaPrimeraSesion: agg?.minFecha ?? null,
            sesionesTotal: agg?.total ?? 0,
            estatus: o.id_estatus != null
              ? ESTATUS_LABELS[o.id_estatus] ?? String(o.id_estatus)
              : "—",
          });
        }
      }
    }

    // ── 8. Year totals ───────────────────────────────────────────────────
    const total = emptyBucket("total", "Total");
    for (const m of meses) {
      total.osisRecibidas += m.osisRecibidas;
      total.osisEjecutadasMes += m.osisEjecutadasMes;
      total.osisRecibidasMesesPosteriores += m.osisRecibidasMesesPosteriores;
      total.osisEjecutadasEnSuMes += m.osisEjecutadasEnSuMes;
      total.osisPendientes += m.osisPendientes;
      total.osisPendientesVencidas += m.osisPendientesVencidas;
      total.osisPendientesProximoMes += m.osisPendientesProximoMes;
      total.osisRezagadasEjecutadas += m.osisRezagadasEjecutadas;
      total.osisEjecutadasOtroMes += m.osisEjecutadasOtroMes;
      total.osisPlanificadas += m.osisPlanificadas;
      total.participantesPlanificados += m.participantesPlanificados;
      total.participantesLista += m.participantesLista;
      total.certificados += m.certificados;
      total.pvc += m.pvc;
      total.certificadosEmitidos += m.certificadosEmitidos;
      total.pvcEmitidos += m.pvcEmitidos;
    }
    // Snapshot/carry-over totals must not double-count the same OSI across months:
    // - arrastradas: unique OSIs carried over at any point in the year (matches metricOsis["arrastradas_total"])
    // - pendientesProximosMeses: OSIs still pending at the end of the last tracked month
    total.osisArrastradas = metricOsis["arrastradas_total"]?.length ?? 0;
    const lastMesBucket = meses[meses.length - 1];
    total.osisPendientesProximosMeses = lastMesBucket?.osisPendientesProximosMeses ?? 0;
    if (lastMesBucket) {
      metricOsis["pendientesProximosMeses_total"] =
        metricOsis[`pendientesProximosMeses_${lastMesBucket.mes}`] ?? [];
    }

    const yearsDisponibles = Array.from(yearsSet)
      .filter((y) => y >= INDICADORES_START_YEAR)
      .sort((a, b) => b - a);

    return {
      data: { year, meses, total, yearsDisponibles, osisList, metricOsis },
      error: null,
    };
  } catch (err) {
    console.error("Unexpected error in getIndicadoresGestionMensual:", err);
    return {
      data: null,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}
