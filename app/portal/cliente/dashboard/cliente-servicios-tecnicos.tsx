"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  Calendar,
  Download,
  FileSearch,
  FileText,
  FolderOpen,
  MapPin,
  Search,
  SunMedium,
  Volume2,
  Waves,
  Wind,
  X,
} from "lucide-react";
import type {
  ClienteServicioTecnicoRow,
  ClienteServiciosTecnicosFilters,
  ServicioTecnicoModulo,
} from "@/types";
import type { ClienteStDocumentosOverview } from "@/app/actions/st-documentos-cliente";
import { ClientePdfModal, type ClientePdfModalDoc } from "./cliente-pdf-modal";
import { ClienteStFolderExplorer } from "./cliente-st-folder-explorer";

interface ClienteServiciosTecnicosProps {
  reports: ClienteServicioTecnicoRow[];
  showSedeFilter?: boolean;
  stDocumentosOverview?: ClienteStDocumentosOverview;
}

const MODULO_CONFIG: Record<
  ServicioTecnicoModulo,
  {
    label: string;
    badgeClass: string;
    iconBg: string;
    iconText: string;
    Icon: typeof SunMedium;
  }
> = {
  iluminacion: {
    label: "Iluminación",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200/80",
    iconBg: "bg-amber-50 border-amber-100",
    iconText: "text-amber-600",
    Icon: SunMedium,
  },
  ruido: {
    label: "Ruido Ocupacional",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200/80",
    iconBg: "bg-indigo-50 border-indigo-100",
    iconText: "text-indigo-600",
    Icon: Volume2,
  },
  monoxido: {
    label: "Monóxido de Carbono (CO)",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200/80",
    iconBg: "bg-rose-50 border-rose-100",
    iconText: "text-rose-600",
    Icon: Wind,
  },
  vibracion: {
    label: "Vibración Ocupacional",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200/80",
    iconBg: "bg-cyan-50 border-cyan-100",
    iconText: "text-cyan-600",
    Icon: Waves,
  },
  ergonomia: {
    label: "Ergonomía Ocupacional",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200/80",
    iconBg: "bg-orange-50 border-orange-100",
    iconText: "text-[#EA580C]",
    Icon: Activity,
  },
  otro: {
    label: "Informe Técnico",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200/80",
    iconBg: "bg-slate-100 border-slate-200",
    iconText: "text-slate-600",
    Icon: FileText,
  },
};

export function ClienteServiciosTecnicos({
  reports,
  showSedeFilter = false,
  stDocumentosOverview,
}: ClienteServiciosTecnicosProps) {
  const standaloneFolders = stDocumentosOverview?.standaloneRootFolders || [];
  const reportFileCounts = stDocumentosOverview?.reportFileCounts || {};
  const hasStandaloneFolders = standaloneFolders.length > 0;
  const [subView, setSubView] = useState<"evaluaciones" | "carpetas">(
    reports.length === 0 && hasStandaloneFolders ? "carpetas" : "evaluaciones",
  );
  const [activeFolderReport, setActiveFolderReport] =
    useState<ClienteServicioTecnicoRow | null>(null);
  const [filters, setFilters] = useState<ClienteServiciosTecnicosFilters>({});
  const [activePdfModal, setActivePdfModal] = useState<{
    title: string;
    subtitle?: string;
    documents: ClientePdfModalDoc[];
  } | null>(null);

  const moduloCounts = useMemo(() => {
    const map = new Map<ServicioTecnicoModulo, number>();
    for (const r of reports) {
      map.set(r.modulo, (map.get(r.modulo) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [reports]);

  const availableSedes = useMemo(() => {
    const map = new Map<number, string>();
    for (const r of reports) {
      if (r.id_sede != null && r.sede_nombre) {
        map.set(r.id_sede, r.sede_nombre);
      }
    }
    return Array.from(map.entries())
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = (filters.searchTerm || "").trim().toLowerCase();
    return reports.filter((r) => {
      if (filters.modulo && r.modulo !== filters.modulo) return false;
      if (filters.sedeId && r.id_sede !== filters.sedeId) return false;
      if (filters.dateFrom && (!r.fecha_medicion || r.fecha_medicion < filters.dateFrom)) {
        return false;
      }
      if (filters.dateTo && (!r.fecha_medicion || r.fecha_medicion > filters.dateTo)) {
        return false;
      }
      if (!q) return true;
      const modLabel = MODULO_CONFIG[r.modulo]?.label.toLowerCase() || "";
      return (
        r.titulo.toLowerCase().includes(q) ||
        r.osi.toLowerCase().includes(q) ||
        r.codigo_evaluacion.toLowerCase().includes(q) ||
        r.sede_nombre.toLowerCase().includes(q) ||
        modLabel.includes(q)
      );
    });
  }, [reports, filters]);

  const hasActiveFilters =
    !!filters.searchTerm ||
    !!filters.modulo ||
    !!filters.sedeId ||
    !!filters.dateFrom ||
    !!filters.dateTo;

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "Sin fecha";
    const date = dateStr.includes("T")
      ? new Date(dateStr)
      : new Date(dateStr + "T12:00:00");
    return date.toLocaleDateString("es-VE", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const handleOpenPdf = (report: ClienteServicioTecnicoRow) => {
    const pdfUrl = `/api/portal/cliente/servicios-tecnicos/${report.id}/pdf`;
    const cfg = MODULO_CONFIG[report.modulo] || MODULO_CONFIG.otro;
    setActivePdfModal({
      title: report.titulo,
      subtitle: [
        cfg.label,
        report.osi ? report.osi : null,
        report.codigo_evaluacion || null,
      ]
        .filter(Boolean)
        .join(" • "),
      documents: [
        {
          id: report.id,
          label: "Informe Técnico (PDF)",
          url: pdfUrl,
          downloadUrl: `${pdfUrl}?download=true`,
          icon: "file",
        },
      ],
    });
  };

  return (
    <div className="space-y-5">
      {/* Sub-view Switcher when standalone folders exist */}
      {hasStandaloneFolders && (
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200/80 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <button
            type="button"
            onClick={() => setSubView("evaluaciones")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              subView === "evaluaciones"
                ? "bg-orange-50 text-[#EA580C] border border-orange-200/70"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Evaluaciones</span>
            <span className="font-mono text-[11px] opacity-80">{reports.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView("carpetas")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              subView === "carpetas"
                ? "bg-orange-50 text-[#EA580C] border border-orange-200/70"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Carpetas y Documentos</span>
            <span className="font-mono text-[11px] opacity-80">
              {standaloneFolders.length}
            </span>
          </button>
        </div>
      )}

      {subView === "carpetas" && hasStandaloneFolders ? (
        <ClienteStFolderExplorer
          initialRootFolders={standaloneFolders}
          availableSedes={stDocumentosOverview?.sedes || []}
          showSedeFilter={showSedeFilter}
          title="Carpetas y Documentos por Mes / OSI"
          subtitle="Servicios técnicos organizados por mes, OSI y sede"
        />
      ) : (
        <>
          {/* Light Architectural Summary + Quick Discipline Filter Chips */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 sm:p-5 space-y-4">
        {/* Discipline Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilters((prev) => ({ ...prev, modulo: undefined }))}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              !filters.modulo
                ? "bg-orange-50 text-[#EA580C] border-orange-200"
                : "bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100"
            }`}
          >
            <span>Todas las evaluaciones</span>
            <span className="font-mono text-[11px] opacity-80">{reports.length}</span>
          </button>

          {moduloCounts.map(([mod, count]) => {
            const cfg = MODULO_CONFIG[mod] || MODULO_CONFIG.otro;
            const Icon = cfg.Icon;
            const isSelected = filters.modulo === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    modulo: isSelected ? undefined : mod,
                  }))
                }
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  isSelected
                    ? cfg.badgeClass
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{cfg.label}</span>
                <span className="font-mono text-[11px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Search + Sede + Date Toolbar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100">
          <div className="relative md:col-span-5">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={filters.searchTerm || ""}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  searchTerm: e.target.value || undefined,
                }))
              }
              placeholder="Buscar informe, OSI, código o sede..."
              className="w-full h-10 pl-10 pr-8 text-sm text-slate-900 bg-slate-50/70 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-500/10 transition-all"
            />
            {filters.searchTerm && (
              <button
                type="button"
                onClick={() =>
                  setFilters((prev) => ({ ...prev, searchTerm: undefined }))
                }
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {showSedeFilter && availableSedes.length > 0 && (
            <div className="md:col-span-3">
              <select
                value={filters.sedeId || ""}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sedeId: e.target.value ? Number(e.target.value) : undefined,
                  }))
                }
                className="w-full h-10 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-500/10"
              >
                <option value="">Todas las sedes</option>
                {availableSedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            className={`grid grid-cols-2 gap-2 ${
              showSedeFilter && availableSedes.length > 0
                ? "md:col-span-4"
                : "md:col-span-7"
            }`}
          >
            <input
              type="date"
              value={filters.dateFrom || ""}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  dateFrom: e.target.value || undefined,
                }))
              }
              aria-label="Fecha desde"
              className="min-w-0 w-full h-10 px-3 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-500/10"
            />
            <input
              type="date"
              value={filters.dateTo || ""}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  dateTo: e.target.value || undefined,
                }))
              }
              aria-label="Fecha hasta"
              className="min-w-0 w-full h-10 px-3 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-500/10"
            />
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {filteredReports.length} de {reports.length} informes
            </span>
            <button
              type="button"
              onClick={() => setFilters({})}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Limpiar filtros
            </button>
          </div>
        )}
      </div>

      {/* Reports List */}
      {filteredReports.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-14 flex flex-col items-center justify-center text-center px-4">
          <FileSearch className="w-10 h-10 text-slate-300 mb-3" />
          <p className="text-slate-600 text-sm font-medium">
            No se encontraron informes técnicos con los filtros aplicados.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {filteredReports.map((report) => {
            const cfg = MODULO_CONFIG[report.modulo] || MODULO_CONFIG.otro;
            const ModIcon = cfg.Icon;
            const downloadUrl = `/api/portal/cliente/servicios-tecnicos/${report.id}/pdf?download=true`;

            return (
              <div
                key={report.id}
                onClick={() => handleOpenPdf(report)}
                className="bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-orange-300 rounded-2xl p-5 sm:px-6 transition-all cursor-pointer group"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    <div
                      className={`w-11 h-11 rounded-xl border ${cfg.iconBg} ${cfg.iconText} flex items-center justify-center shrink-0`}
                    >
                      <ModIcon className="w-5 h-5" />
                    </div>
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border ${cfg.badgeClass}`}
                        >
                          {cfg.label}
                        </span>
                        {report.osi && (
                          <span className="text-[11px] font-semibold font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded-lg border border-slate-200/70">
                            {report.osi}
                          </span>
                        )}
                        {report.codigo_evaluacion && (
                          <span className="text-xs font-mono text-slate-400">
                            {report.codigo_evaluacion}
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-semibold text-slate-900 tracking-tight group-hover:text-[#EA580C] transition-colors">
                        {report.titulo}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {formatDate(report.fecha_medicion)}
                        </span>
                        {report.sede_nombre && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {report.sede_nombre}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(reportFileCounts[report.id] || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveFolderReport(report)}
                        className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 transition-colors flex-1 sm:flex-initial cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Archivos (+{reportFileCounts[report.id]})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenPdf(report)}
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold rounded-xl bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-orange-200/70 transition-colors flex-1 sm:flex-initial cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Ver Informe PDF</span>
                    </button>

                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors flex-1 sm:flex-initial"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Descargar</span>
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {activeFolderReport && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
          onClick={() => setActiveFolderReport(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <ClienteStFolderExplorer
              reporteId={activeFolderReport.id}
              title={activeFolderReport.titulo}
              subtitle={[
                MODULO_CONFIG[activeFolderReport.modulo]?.label,
                activeFolderReport.osi || null,
                activeFolderReport.codigo_evaluacion || null,
              ]
                .filter(Boolean)
                .join(" • ")}
              pinnedMainPdf={{
                id: activeFolderReport.id,
                label: `${activeFolderReport.titulo || "Informe Técnico"}.pdf`,
                url: `/api/portal/cliente/servicios-tecnicos/${activeFolderReport.id}/pdf`,
                downloadUrl: `/api/portal/cliente/servicios-tecnicos/${activeFolderReport.id}/pdf?download=true`,
              }}
              onClose={() => setActiveFolderReport(null)}
            />
          </div>
        </div>
      )}

      {activePdfModal && (
        <ClientePdfModal
          isOpen={!!activePdfModal}
          onClose={() => setActivePdfModal(null)}
          title={activePdfModal.title}
          subtitle={activePdfModal.subtitle}
          documents={activePdfModal.documents}
          initialDocId={activePdfModal.documents[0]?.id}
        />
      )}
    </div>
  );
}
