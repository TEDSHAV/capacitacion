"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import type {
  ClienteMetrics,
  ClienteBatchSummary,
  ClienteFilterOptions,
  ClienteCertificateFilters,
  ClienteCertificateRow,
  HiddenBatchSummary,
  ClienteServicioTecnicoRow,
  ClienteExpirationSummary,
} from "@/types";
import {
  getClienteCertificates,
  getClientePortalQuery,
} from "@/app/actions/cliente-portal";
import { ClienteMetricsCards } from "./cliente-metrics";
import { ClienteFilters } from "./cliente-filters";
import { ClienteBatches } from "./cliente-batches";
import { ClientePagination } from "./cliente-pagination";
import { ClientePendingBatches } from "./cliente-pending-batches";
import { ClienteServiciosTecnicos } from "./cliente-servicios-tecnicos";
import type { ClienteStDocumentosOverview } from "@/app/actions/st-documentos-cliente";
import {
  ClienteExpirations,
  ClienteExpirationsSpotlight,
} from "./cliente-expirations";
import {
  Loader2,
  FileSearch,
  GraduationCap,
  ShieldCheck,
  CalendarClock,
  AlertCircle,
} from "lucide-react";

type PortalTab = "capacitacion" | "renovaciones" | "servicios-tecnicos";

interface ClienteDashboardClientProps {
  empresaId: number;
  empresaNombre: string;
  userDisplayName?: string;
  initialMetrics: ClienteMetrics;
  initialBatches: ClienteBatchSummary[];
  initialTotalCount: number;
  filterOptions: ClienteFilterOptions;
  expirations: ClienteExpirationSummary;
  showSedeFilter?: boolean;
  showCiudadFilter?: boolean;
  initialHiddenBatches?: HiddenBatchSummary[];
  initialStReports?: ClienteServicioTecnicoRow[];
  stDocumentosOverview?: ClienteStDocumentosOverview;
}

const DEFAULT_FILTERS: ClienteCertificateFilters = {
  type: "all",
};

const ITEMS_PER_PAGE = 10;

export function ClienteDashboardClient({
  empresaId,
  empresaNombre,
  userDisplayName,
  initialMetrics,
  initialBatches,
  initialTotalCount,
  filterOptions,
  expirations,
  showSedeFilter = false,
  showCiudadFilter = false,
  initialHiddenBatches = [],
  initialStReports = [],
  stDocumentosOverview,
}: ClienteDashboardClientProps) {
  const stStandaloneCount = stDocumentosOverview?.standaloneRootFolders?.length || 0;
  const hasStReports = initialStReports.length > 0 || stStandaloneCount > 0;
  const [activeTab, setActiveTab] = useState<PortalTab>("capacitacion");
  const [filters, setFilters] = useState<ClienteCertificateFilters>(DEFAULT_FILTERS);
  const [metrics, setMetrics] = useState<ClienteMetrics>(initialMetrics);
  const [batches, setBatches] = useState<ClienteBatchSummary[]>(initialBatches);
  const [totalCount, setTotalCount] = useState(initialTotalCount);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [expandedOsi, setExpandedOsi] = useState<number | null>(null);
  const [expandedCertificates, setExpandedCertificates] = useState<ClienteCertificateRow[]>([]);
  const [expandedLoading, setExpandedLoading] = useState(false);

  const hasInitialized = useRef(false);
  const requestSeqRef = useRef(0);
  const expandSeqRef = useRef(0);
  const batchesSectionRef = useRef<HTMLDivElement>(null);

  const hasActiveFilters =
    !!filters.searchTerm ||
    filters.type === "carnets" ||
    !!filters.courseId ||
    !!filters.cityId ||
    !!filters.sedeId ||
    !!filters.dateFrom ||
    !!filters.dateTo;

  const totalAttention =
    expirations.totalAttentionCerts + expirations.totalAttentionCarnets;
  const hasUrgentAttention =
    expirations.expiredRecent.certs +
      expirations.expiredRecent.carnets +
      expirations.urgent30.certs +
      expirations.urgent30.carnets >
    0;

  // Single consolidated server round-trip with race-condition protection
  const loadPortalData = useCallback(
    async (nextFilters: ClienteCertificateFilters, nextPage: number) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setQueryError(null);
      try {
        const res = await getClientePortalQuery(
          empresaId,
          nextFilters,
          nextPage,
          ITEMS_PER_PAGE,
        );
        if (seq !== requestSeqRef.current) return;
        if (res.error || !res.data) {
          setQueryError(res.error || "No se pudieron actualizar los datos.");
          return;
        }
        setMetrics(res.data.metrics);
        setBatches(res.data.batches);
        setTotalCount(res.data.totalCount);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        console.error("Error loading portal data:", err);
        setQueryError("Error de conexión al consultar los registros.");
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [empresaId],
  );

  const loadExpandedCertificates = useCallback(
    async (nroOsi: number) => {
      const seq = ++expandSeqRef.current;
      setExpandedLoading(true);
      try {
        const { data } = await getClienteCertificates(
          empresaId,
          { ...filters, nroOsi },
          1,
          999,
        );
        if (seq !== expandSeqRef.current) return;
        setExpandedCertificates(data || []);
      } catch (err) {
        if (seq !== expandSeqRef.current) return;
        console.error("Error loading expanded certificates:", err);
        setExpandedCertificates([]);
      } finally {
        if (seq === expandSeqRef.current) {
          setExpandedLoading(false);
        }
      }
    },
    [empresaId, filters],
  );

  useEffect(() => {
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      return;
    }
    loadPortalData(filters, currentPage);
  }, [filters, currentPage, loadPortalData]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === "#servicios-pendientes") {
        setActiveTab("capacitacion");
        setTimeout(() => {
          document
            .getElementById("servicios-pendientes")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const handleFilterChange = (newFilters: ClienteCertificateFilters) => {
    setFilters({ ...newFilters, nroOsi: undefined });
    setCurrentPage(1);
    setExpandedOsi(null);
    setExpandedCertificates([]);
  };

  const handleClearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setCurrentPage(1);
    setExpandedOsi(null);
    setExpandedCertificates([]);
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    setExpandedOsi(null);
    setExpandedCertificates([]);
    batchesSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleToggleExpand = (nroOsi: number) => {
    if (expandedOsi === nroOsi) {
      setExpandedOsi(null);
      setExpandedCertificates([]);
    } else {
      setExpandedOsi(nroOsi);
      setExpandedCertificates([]);
      loadExpandedCertificates(nroOsi);
    }
  };

  return (
    <div className="space-y-6">
      {/* Segmented Workspace Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <button
            type="button"
            onClick={() => setActiveTab("capacitacion")}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              activeTab === "capacitacion"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>Certificados y Carnets</span>
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums ${
                activeTab === "capacitacion"
                  ? "bg-emerald-500 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {totalCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("renovaciones")}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
              activeTab === "renovaciones"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <CalendarClock className="w-4 h-4" />
            <span>Próximos Vencimientos</span>
            {totalAttention > 0 && (
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums font-bold ${
                  activeTab === "renovaciones"
                    ? "bg-emerald-500 text-white"
                    : hasUrgentAttention
                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                      : "bg-amber-50 text-amber-800 border border-amber-200"
                }`}
              >
                {totalAttention}
              </span>
            )}
          </button>

          {hasStReports && (
            <button
              type="button"
              onClick={() => setActiveTab("servicios-tecnicos")}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === "servicios-tecnicos"
                  ? "bg-[#EA580C] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Servicios Técnicos</span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums ${
                  activeTab === "servicios-tecnicos"
                    ? "bg-orange-500 text-white"
                    : "bg-orange-50 text-[#EA580C] border border-orange-200/70"
                }`}
              >
                {initialStReports.length + stStandaloneCount}
              </span>
            </button>
          )}
        </div>

        {loading && activeTab === "capacitacion" && (
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-3 py-1.5 rounded-full">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Actualizando resultados...</span>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {activeTab === "servicios-tecnicos" && hasStReports ? (
        <ClienteServiciosTecnicos
          reports={initialStReports}
          showSedeFilter={showSedeFilter}
          stDocumentosOverview={stDocumentosOverview}
        />
      ) : activeTab === "renovaciones" ? (
        <ClienteExpirations
          expirations={expirations}
          empresaNombre={empresaNombre}
          userDisplayName={userDisplayName}
        />
      ) : (
        <div className="space-y-6">
          {/* Interactive Bento KPIs + Course Distribution */}
          <ClienteMetricsCards
            metrics={metrics}
            expirations={expirations}
            stReportsCount={initialStReports.length}
            activeTypeFilter={filters.type}
            activeCourseFilter={filters.courseId}
            onSelectTypeFilter={(nextType) =>
              handleFilterChange({ ...filters, type: nextType })
            }
            onSelectCourseFilter={(courseId) =>
              handleFilterChange({ ...filters, courseId })
            }
            onOpenExpirations={() => setActiveTab("renovaciones")}
            onOpenServiciosTecnicos={() => setActiveTab("servicios-tecnicos")}
          />

          {/* Compact Spotlight Strip if Credentials Need Renewal */}
          <ClienteExpirationsSpotlight
            expirations={expirations}
            onOpenExpirations={() => setActiveTab("renovaciones")}
          />

          {/* Filter Toolbar */}
          <div ref={batchesSectionRef} className="scroll-mt-20 space-y-4">
            <ClienteFilters
              filters={filters}
              onChange={handleFilterChange}
              onClear={handleClearFilters}
              options={filterOptions}
              showSedeFilter={showSedeFilter}
              showCiudadFilter={showCiudadFilter}
              totalBatchesCount={totalCount}
            />

            {queryError && (
              <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{queryError}</span>
              </div>
            )}

            {/* Issued Batches List */}
            <div
              className={`space-y-4 transition-opacity duration-150 ${
                loading ? "opacity-60 pointer-events-none" : "opacity-100"
              }`}
            >
              {batches.length > 0 ? (
                <>
                  <ClienteBatches
                    batches={batches}
                    onToggleExpand={handleToggleExpand}
                    expandedOsi={expandedOsi}
                    expandedCertificates={expandedCertificates}
                    expandedLoading={expandedLoading}
                    title={
                      hasActiveFilters
                        ? "Lotes Encontrados"
                        : "Lotes de Capacitación Emitidos"
                    }
                  />
                  {totalCount > ITEMS_PER_PAGE && (
                    <ClientePagination
                      currentPage={currentPage}
                      totalCount={totalCount}
                      itemsPerPage={ITEMS_PER_PAGE}
                      onPageChange={handlePageChange}
                    />
                  )}
                </>
              ) : (
                <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-16 px-4 flex flex-col items-center justify-center text-center">
                  <FileSearch className="w-10 h-10 text-slate-300 mb-3" />
                  <p className="text-sm font-medium text-slate-700">
                    {hasActiveFilters
                      ? "No se encontraron lotes con los filtros aplicados."
                      : "Aún no hay certificados habilitados para esta cuenta."}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="mt-3 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pending Services (Hidden Batches) — Placed cleanly at the bottom */}
          {initialHiddenBatches.length > 0 && (
            <div className="pt-2">
              <ClientePendingBatches batches={initialHiddenBatches} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
