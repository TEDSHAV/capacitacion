"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, Info, Settings, BarChart3, Clock, UserPlus } from "lucide-react";
import type {
  ContratacionFacilitadoresResponse,
  GestionMensualResponse,
  IndicadoresFilterOptions,
  IndicadoresResponse,
} from "@/types";
import { getIndicadoresCertificados72h } from "@/app/actions/indicadores-certificados";
import { getIndicadoresGestionMensual } from "@/app/actions/indicadores-gestion";
import { getIndicadoresContratacionFacilitadores } from "@/app/actions/indicadores-contratacion";
import { cachePortalData } from "@/lib/offline/portal-data-cache";
import { fetchWithOfflineFallback } from "@/lib/offline/use-offline-data";
import { useOnlineStatus } from "@/lib/offline/use-online-status";
import {
  INDICADORES_START_MES,
  INDICADORES_START_YEAR,
  INDICADORES_START_MONTH,
  isMesTracked,
} from "@/lib/indicadores-cutoff";
import { CachedDataBanner } from "@/components/CachedDataBanner";
import FilterBar, { type IndicadoresFilterState } from "./components/FilterBar";
import GestionMensualTable from "./components/GestionMensualTable";
import Certificados72hView from "./components/Certificados72hView";
import ContratacionFacilitadoresView from "./components/ContratacionFacilitadoresView";
import IndicadorDetailModal from "./components/IndicadorDetailModal";
import ExportIndicadoresModal from "./components/ExportIndicadoresModal";
import type { IndicadorOsiItem } from "@/types";
import { Download } from "lucide-react";

interface Props {
  user: { id?: string } | null;
  filterOptions: IndicadoresFilterOptions;
  shellUrl: string;
}

type IndicadorTab = "gestion" | "72h" | "contratacion";

const TAB_DEFS: {
  id: IndicadorTab;
  label: string;
  icon: typeof BarChart3;
  subtitle: string;
}[] = [
  {
    id: "gestion",
    label: "Gestión Mensual",
    icon: BarChart3,
    subtitle:
      "Flujo mensual de OSIs: recibidas, ejecutadas, arrastradas y pendientes para próximos meses.",
  },
  {
    id: "72h",
    label: "Certificados (3 días)",
    icon: Clock,
    subtitle:
      "Control de emisión de certificados dentro de 3 días hábiles tras la última sesión.",
  },
  {
    id: "contratacion",
    label: "Contratación de Facilitadores",
    icon: UserPlus,
    subtitle:
      "Crecimiento mensual de la plantilla de facilitadores, ubicaciones y conversión de entrevistas.",
  },
];

const CURRENT_YEAR = new Date().getFullYear();

const DEFAULT_STATE: IndicadoresFilterState = {
  osiIds: [],
  year: CURRENT_YEAR,
  empresaId: "",
  facilitadorId: "",
  estadoId: "",
  soloIncumplimientos: false,
};

/** "YYYY-MM" of the month the cards should open on for a given year. */
function defaultMesForYear(year: number): string {
  if (year < INDICADORES_START_YEAR) return INDICADORES_START_MES;
  const month = year === CURRENT_YEAR ? new Date().getMonth() + 1 : 12;
  const clamped =
    year === INDICADORES_START_YEAR
      ? Math.max(month, INDICADORES_START_MONTH)
      : month;
  return `${year}-${String(clamped).padStart(2, "0")}`;
}

/**
 * The 72h section is scoped to the selected month (derived from `selectedMes`),
 * so the page has a single period control shared with the monthly matrix highlight.
 */
function build72hFilters(state: IndicadoresFilterState, selectedMes: string) {
  if (!/^\d{4}-\d{2}$/.test(selectedMes)) {
    return {
      osiIds: state.osiIds.length ? state.osiIds : undefined,
      fechaFrom: undefined,
      fechaTo: undefined,
      empresaId: state.empresaId || undefined,
      facilitadorId: state.facilitadorId || undefined,
      estadoId: state.estadoId || undefined,
      soloIncumplimientos: state.soloIncumplimientos || undefined,
    };
  }
  const [yStr, mStr] = selectedMes.split("-");
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const lastDay = new Date(y, m, 0).getDate();
  const fechaFrom = `${selectedMes}-01`;
  const fechaTo = `${selectedMes}-${String(lastDay).padStart(2, "0")}`;
  return {
    osiIds: state.osiIds.length ? state.osiIds : undefined,
    fechaFrom,
    fechaTo,
    empresaId: state.empresaId || undefined,
    facilitadorId: state.facilitadorId || undefined,
    estadoId: state.estadoId || undefined,
    soloIncumplimientos: state.soloIncumplimientos || undefined,
  };
}

function buildGestionFilters(state: IndicadoresFilterState) {
  return {
    year: state.year,
    empresaId: state.empresaId || undefined,
    facilitadorId: state.facilitadorId || undefined,
    estadoId: state.estadoId || undefined,
  };
}

// Module-level in-memory caches per tab for instant navigation (0ms) across tabs and months
const gestionMemCache = new Map<string, { data: GestionMensualResponse | null; error: string | null }>();
const res72hMemCache = new Map<string, { data: IndicadoresResponse | null; error: string | null }>();
const contratacionMemCache = new Map<string, { data: ContratacionFacilitadoresResponse | null; error: string | null }>();

export default function IndicadoresClient({ user: _user, filterOptions, shellUrl: _shellUrl }: Props) {
  void _user;
  void _shellUrl;
  const searchParams = useSearchParams();
  const isOnline = useOnlineStatus();
  const defaultMes = defaultMesForYear(CURRENT_YEAR);
  const initialGestionKey = `${CURRENT_YEAR}_all_all_all`;
  const initialGestionCache = gestionMemCache.get(initialGestionKey);

  const [filterState, setFilterState] = useState<IndicadoresFilterState>(DEFAULT_STATE);
  const [selectedMes, setSelectedMes] = useState(defaultMes);
  const [activeTab, setActiveTab] = useState<IndicadorTab>("gestion");

  const [gestion, setGestion] = useState<GestionMensualResponse | null>(
    initialGestionCache?.data ?? null
  );
  const [gestionFromCache, setGestionFromCache] = useState(false);
  const [gestionCachedAt, setGestionCachedAt] = useState<number | null>(null);

  const [data, setData] = useState<IndicadoresResponse | null>(null);
  const [contratacion, setContratacion] = useState<ContratacionFacilitadoresResponse | null>(null);
  const [loadingGestion, setLoadingGestion] = useState(!initialGestionCache);
  const [loading72h, setLoading72h] = useState(false);
  const [loadingContratacion, setLoadingContratacion] = useState(false);
  const [error, setError] = useState<string | null>(initialGestionCache?.error ?? null);

  const loading =
    activeTab === "gestion"
      ? loadingGestion
      : activeTab === "72h"
        ? loading72h
        : loadingContratacion;

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExportingContratacionPdf, setIsExportingContratacionPdf] = useState(false);
  const [detailModalState, setDetailModalState] = useState<{
    isOpen: boolean;
    title: string;
    periodLabel: string;
    items: IndicadorOsiItem[];
    metricKey: string;
  }>({
    isOpen: false,
    title: "",
    periodLabel: "",
    items: [],
    metricKey: "",
  });

  const hasInitialized = useRef(false);

  // Cache filter options on mount
  useEffect(() => {
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      cachePortalData(
        "dash_indicadores_filters",
        "dash_indicadores",
        filterOptions
      ).catch(() => {});
    }
  }, [filterOptions]);

  // Initialize from URL params
  useEffect(() => {
    const osiIdsParam = searchParams.get("osis");
    const year = searchParams.get("year");
    const mes = searchParams.get("mes");
    const empresa = searchParams.get("empresa");
    const facilitador = searchParams.get("facilitador");
    const estado = searchParams.get("estado");
    const breach = searchParams.get("breach");
    const tab = searchParams.get("tab");

    const next: IndicadoresFilterState = { ...DEFAULT_STATE };
    if (osiIdsParam) {
      next.osiIds = osiIdsParam
        .split(",")
        .map((s) => parseInt(s, 10))
        .filter((n) => Number.isFinite(n));
    }
    const parsedYear = year ? parseInt(year, 10) : NaN;
    if (Number.isFinite(parsedYear)) next.year = parsedYear;
    if (empresa) next.empresaId = empresa;
    if (facilitador) next.facilitadorId = facilitador;
    if (estado) next.estadoId = estado;
    if (breach === "1") next.soloIncumplimientos = true;
    setFilterState(next);

    let initMes: string;
    if (mes && /^\d{4}-\d{2}$/.test(mes)) {
      initMes = isMesTracked(mes) ? mes : defaultMesForYear(next.year);
    } else {
      initMes = defaultMesForYear(next.year);
    }
    setSelectedMes(initMes);

    if (tab === "72h" || tab === "gestion" || tab === "contratacion") {
      setActiveTab(tab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync URL params
  useEffect(() => {
    const params = new URLSearchParams();
    if (filterState.osiIds.length)
      params.set("osis", filterState.osiIds.join(","));
    params.set("year", String(filterState.year));
    params.set("mes", selectedMes);
    if (filterState.empresaId) params.set("empresa", filterState.empresaId);
    if (filterState.facilitadorId)
      params.set("facilitador", filterState.facilitadorId);
    if (filterState.estadoId) params.set("estado", filterState.estadoId);
    if (filterState.soloIncumplimientos) params.set("breach", "1");
    if (activeTab !== "gestion") params.set("tab", activeTab);
    const newUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState({}, "", newUrl);
  }, [filterState, selectedMes, activeTab]);

  // 1. Gestión Mensual — independent of selectedMes & activeTab (drives year selector & mesActual)
  const fetchGestion = useCallback(async (forceRefresh = false) => {
    const gestionKey = `${filterState.year}_${filterState.empresaId || "all"}_${filterState.facilitadorId || "all"}_${filterState.estadoId || "all"}`;
    if (forceRefresh) gestionMemCache.delete(gestionKey);
    const cached = forceRefresh ? null : gestionMemCache.get(gestionKey);
    if (cached) {
      setGestion(cached.data);
      setError(cached.error);
      setLoadingGestion(false);
    } else {
      setLoadingGestion(true);
      setError(null);
    }

    const gestionFilters = buildGestionFilters(filterState);
    const filterKey = JSON.stringify({
      empresaId: gestionFilters.empresaId,
      facilitadorId: gestionFilters.facilitadorId,
      estadoId: gestionFilters.estadoId,
    });
    const res = await fetchWithOfflineFallback(
      `dash_indicadores_gestion_${filterState.year}_${filterKey}`,
      "dash_indicadores",
      () => getIndicadoresGestionMensual(gestionFilters)
    ).catch((err) => {
      console.error("Error loading gestion mensual:", err);
      return null;
    });

    const newGestion = res?.data.data ?? null;
    const err = res?.data.error ?? null;
    if (newGestion) {
      setGestion(newGestion);
      setGestionFromCache(res?.fromCache ?? false);
      setGestionCachedAt(res?.cachedAt ?? null);
    } else if (!cached) {
      setGestion(null);
    }
    if (!cached || err) setError(err);
    gestionMemCache.set(gestionKey, { data: newGestion || (cached?.data ?? null), error: err });
    setLoadingGestion(false);
  }, [filterState.year, filterState.empresaId, filterState.facilitadorId, filterState.estadoId]);

  useEffect(() => {
    fetchGestion();
  }, [fetchGestion]);

  // 2. Indicador de 3 días — only fetched when the 3-day tab is active
  const fetch72h = useCallback(async (forceRefresh = false) => {
    if (activeTab !== "72h") return;
    const filters72h = build72hFilters(filterState, selectedMes);
    const key = `${selectedMes}_${filterState.osiIds.join(",")}_${filterState.empresaId || "all"}_${filterState.facilitadorId || "all"}_${filterState.estadoId || "all"}_${filters72h.soloIncumplimientos ? "1" : "0"}`;
    if (forceRefresh) res72hMemCache.delete(key);
    const cached = forceRefresh ? null : res72hMemCache.get(key);
    if (cached) {
      setData(cached.data);
      setError(cached.error);
      setLoading72h(false);
    } else {
      setLoading72h(true);
      setError(null);
    }

    const res = await fetchWithOfflineFallback(
      `dash_indicadores_72h_${selectedMes}_${JSON.stringify({
        osiIds: filters72h.osiIds,
        empresaId: filters72h.empresaId,
        facilitadorId: filters72h.facilitadorId,
        estadoId: filters72h.estadoId,
        soloIncumplimientos: filters72h.soloIncumplimientos,
      })}`,
      "dash_indicadores",
      () => getIndicadoresCertificados72h(filters72h)
    ).catch((err) => {
      console.error("Error loading indicadores 3d:", err);
      return null;
    });

    const newRes = res?.data.data ?? null;
    const err = res?.data.error ?? null;
    if (newRes) setData(newRes);
    else if (!cached) setData(null);
    if (!cached || err) setError(err);
    res72hMemCache.set(key, { data: newRes || (cached?.data ?? null), error: err });
    setLoading72h(false);
  }, [activeTab, filterState, selectedMes]);

  useEffect(() => {
    fetch72h();
  }, [fetch72h]);

  // 3. Contratación de Facilitadores — only fetched when that tab is active
  const fetchContratacion = useCallback(async (forceRefresh = false) => {
    if (activeTab !== "contratacion") return;
    const key = `${filterState.year}_${filterState.estadoId || "all"}`;
    if (forceRefresh) contratacionMemCache.delete(key);
    const cached = forceRefresh ? null : contratacionMemCache.get(key);
    if (cached) {
      setContratacion(cached.data);
      setError(cached.error);
      setLoadingContratacion(false);
    } else {
      setLoadingContratacion(true);
      setError(null);
    }

    const res = await fetchWithOfflineFallback(
      `dash_indicadores_contratacion_${filterState.year}_${filterState.estadoId || "all"}`,
      "dash_indicadores",
      () =>
        getIndicadoresContratacionFacilitadores({
          year: filterState.year,
          estadoId: filterState.estadoId || undefined,
        })
    ).catch((err) => {
      console.error("Error loading contratacion facilitadores:", err);
      return null;
    });

    const newRes = res?.data.data ?? null;
    const err = res?.data.error ?? null;
    if (newRes) setContratacion(newRes);
    else if (!cached) setContratacion(null);
    if (!cached || err) setError(err);
    contratacionMemCache.set(key, { data: newRes || (cached?.data ?? null), error: err });
    setLoadingContratacion(false);
  }, [activeTab, filterState.year, filterState.estadoId]);

  useEffect(() => {
    fetchContratacion();
  }, [fetchContratacion]);

  const aggregates = data?.aggregates;

  const years = useMemo(() => {
    const set = new Set<number>();
    if (CURRENT_YEAR >= INDICADORES_START_YEAR) set.add(CURRENT_YEAR);
    if (filterState.year >= INDICADORES_START_YEAR) set.add(filterState.year);
    for (const y of gestion?.yearsDisponibles ?? []) set.add(y);
    return Array.from(set).sort((a, b) => b - a);
  }, [gestion?.yearsDisponibles, filterState.year]);

  const mesActual = useMemo(() => {
    if (!gestion) return null;
    return (
      gestion.meses.find((m) => m.mes === selectedMes) ??
      gestion.meses[gestion.meses.length - 1]
    );
  }, [gestion, selectedMes]);

  const handleFilterChange = useCallback((next: IndicadoresFilterState) => {
    setFilterState((cur) => {
      if (next.year !== cur.year) setSelectedMes(defaultMesForYear(next.year));
      return next;
    });
  }, []);

  const handleExportContratacionPdf = useCallback(async () => {
    if (!contratacion) return;
    const pdfWindow = window.open("", "_blank");
    try {
      setIsExportingContratacionPdf(true);
      const { pdf } = await import("@react-pdf/renderer");
      const { default: IndicadorContratacionPdfDocument } = await import(
        "@/lib/indicador-contratacion-pdf-document"
      );

      const estadoObj = filterState.estadoId
        ? filterOptions.estados.find(
            (s) => String(s.id) === String(filterState.estadoId)
          )
        : null;

      const blob = await pdf(
        <IndicadorContratacionPdfDocument
          data={contratacion}
          selectedMes={selectedMes}
          estadoFiltroLabel={estadoObj?.nombre_estado}
        />
      ).toBlob();

      const url = URL.createObjectURL(blob);
      if (pdfWindow) {
        pdfWindow.location.href = url;
      } else {
        window.open(url, "_blank");
      }
    } catch (err) {
      if (pdfWindow) pdfWindow.close();
      console.error("Error opening contratacion PDF:", err);
    } finally {
      setIsExportingContratacionPdf(false);
    }
  }, [contratacion, filterOptions.estados, filterState.estadoId, selectedMes]);

  return (
    <div className="min-h-screen bg-gray-50/50">
      <FilterBar
        options={filterOptions}
        state={filterState}
        onChange={handleFilterChange}
        years={years}
        selectedMes={selectedMes}
        onSelectMes={setSelectedMes}
        activeTab={activeTab}
        onOpenExport={() => setIsExportModalOpen(true)}
        onExportContratacionPdf={
          contratacion ? handleExportContratacionPdf : undefined
        }
        isExportingContratacionPdf={isExportingContratacionPdf}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Navigation Tabs */}
        <div className="flex border-b border-gray-200 overflow-x-auto">
          {TAB_DEFS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 -mb-px transition-colors whitespace-nowrap bg-transparent ${
                  active
                    ? "border-sky-600 text-sky-700 font-semibold"
                    : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl p-4">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-800">
                Error al cargar los indicadores
              </p>
              <p className="text-xs text-red-700 mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 text-sky-600 animate-spin" />
            <span className="ml-3 text-sm text-gray-500">
              Calculando indicadores…
            </span>
          </div>
        ) : (
          <div className="space-y-6">
            {/* ── Vista 1: Gestión Mensual ───────────────────────────── */}
            {activeTab === "gestion" && (
              <section className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">
                      Gestión mensual de OSIs
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Recibidas por fecha de emisión de la OSI · ejecutadas por fecha de
                      culminación · arrastradas y pendientes para próximos meses.
                    </p>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Los datos confiables comienzan en Ago {INDICADORES_START_YEAR};
                      los meses anteriores no se muestran porque el sistema de
                      seguimiento aún no estaba en uso.
                    </p>
                  </div>
                  {gestion && (
                    <button
                      onClick={() => setIsExportModalOpen(true)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:border-sky-300 hover:text-sky-700 hover:bg-sky-50 transition-all shadow-sm self-start sm:self-auto"
                      title="Exportar Indicador de calidad (PDF / XLSX)"
                    >
                      <Download className="w-4 h-4 text-sky-600" />
                      <span>Indicador de calidad</span>
                    </button>
                  )}
                </div>
                {gestionFromCache && (
                  <CachedDataBanner
                    cachedAt={gestionCachedAt}
                    isOnline={isOnline}
                  />
                )}
                {!gestion || !mesActual ? (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-xl border border-gray-200">
                    <Info className="w-8 h-8 mb-2" />
                    <p className="text-sm">
                      No hay datos de gestión para {filterState.year} con estos filtros.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-gray-500">
                        Mes seleccionado:
                      </span>
                      <span className="bg-sky-50 text-sky-700 rounded-full px-3 py-1 text-xs font-semibold">
                        {mesActual.label}
                      </span>
                    </div>
                    <GestionMensualTable
                      data={gestion}
                      selectedMes={mesActual.mes}
                      onSelectMes={setSelectedMes}
                      onSelectDetail={(info) =>
                        setDetailModalState({
                          isOpen: true,
                          ...info,
                        })
                      }
                    />
                  </>
                )}
              </section>
            )}

            {/* ── Vista 2: Certificados en 3 Días Hábiles ─────────────── */}
            {activeTab === "72h" && (
              <section className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">
                      Certificados emitidos en 3 días hábiles {mesActual ? `· ${mesActual.label}` : ""}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Mide si el registro del certificado en el sistema ocurre dentro de 3 días
                      hábiles (excluyendo fines de semana y feriados venezolanos) tras la
                      última fecha de ejecución. Se usa la fecha de registro (no editable),
                      no la fecha de emisión escrita a mano.
                    </p>
                  </div>
                  <Link
                    href="/dashboard/capacitacion/configuracion/feriados"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50 transition-colors whitespace-nowrap flex-shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Configurar feriados
                  </Link>
                </div>

                {!aggregates || aggregates.totalOsis === 0 || !data ? (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-xl border border-gray-200">
                    <Info className="w-8 h-8 mb-2" />
                    <p className="text-sm">
                      No hay OSIs de capacitación que coincidan con los filtros en este período.
                    </p>
                  </div>
                ) : (
                  <Certificados72hView
                    aggregates={aggregates}
                    rows={data.rows}
                    mesLabel={mesActual?.label}
                    onRefresh={() => fetch72h(true)}
                  />
                )}
              </section>
            )}

            {/* ── Vista 3: Contratación de Facilitadores ──────────────── */}
            {activeTab === "contratacion" && (
              <section className="space-y-4">
                {!contratacion ? (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-xl border border-gray-200">
                    <Info className="w-8 h-8 mb-2" />
                    <p className="text-sm">
                      No hay datos de contratación de facilitadores disponibles.
                    </p>
                  </div>
                ) : (
                  <ContratacionFacilitadoresView
                    data={contratacion}
                    states={filterOptions.estados}
                    selectedMes={selectedMes}
                    estadoIdFilter={filterState.estadoId}
                    onSelectMes={setSelectedMes}
                    onRefresh={() => fetchContratacion(true)}
                  />
                )}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Detail Drill-down Modal */}
      <IndicadorDetailModal
        isOpen={detailModalState.isOpen}
        onClose={() => setDetailModalState((prev) => ({ ...prev, isOpen: false }))}
        title={detailModalState.title}
        periodLabel={detailModalState.periodLabel}
        items={detailModalState.items}
        metricKey={detailModalState.metricKey}
      />

      {/* Export Calidad (IC-GS-DC-01) Modal */}
      {gestion && isExportModalOpen && (
        <ExportIndicadoresModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          data={gestion}
          initialMes={mesActual ? mesActual.mes : selectedMes}
          initialAggregates72h={aggregates}
          activeFilters={{
            empresaId: filterState.empresaId || undefined,
            facilitadorId: filterState.facilitadorId || undefined,
            estadoId: filterState.estadoId || undefined,
          }}
        />
      )}
    </div>
  );
}
