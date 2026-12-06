"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  Calendar,
  CheckCircle2,
  CloudDownload,
  Download,
  FileSearch,
  FileText,
  Filter,
  Loader2,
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
import { cacheDocument } from "@/lib/offline/offline-documents";
import { ClientePdfModal, type ClientePdfModalDoc } from "./cliente-pdf-modal";

interface ClienteServiciosTecnicosProps {
  reports: ClienteServicioTecnicoRow[];
  showSedeFilter?: boolean;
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
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    iconBg: "bg-amber-50",
    iconText: "text-amber-600",
    Icon: SunMedium,
  },
  ruido: {
    label: "Ruido Ocupacional",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    iconBg: "bg-indigo-50",
    iconText: "text-indigo-600",
    Icon: Volume2,
  },
  monoxido: {
    label: "Monóxido de Carbono (CO)",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
    iconBg: "bg-rose-50",
    iconText: "text-rose-600",
    Icon: Wind,
  },
  vibracion: {
    label: "Vibración Ocupacional",
    badgeClass: "bg-cyan-50 text-cyan-800 border-cyan-200",
    iconBg: "bg-cyan-50",
    iconText: "text-cyan-600",
    Icon: Waves,
  },
  ergonomia: {
    label: "Ergonomía Ocupacional",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    iconBg: "bg-orange-50",
    iconText: "text-[#F5803E]",
    Icon: Activity,
  },
  otro: {
    label: "Informe Técnico",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    iconBg: "bg-slate-100",
    iconText: "text-slate-600",
    Icon: FileText,
  },
};

export function ClienteServiciosTecnicos({
  reports,
  showSedeFilter = false,
}: ClienteServiciosTecnicosProps) {
  const [filters, setFilters] = useState<ClienteServiciosTecnicosFilters>({});
  const [offlineCachingId, setOfflineCachingId] = useState<string | null>(null);
  const [offlineCached, setOfflineCached] = useState<Set<string>>(new Set());
  const [activePdfModal, setActivePdfModal] = useState<{
    title: string;
    subtitle?: string;
    documents: ClientePdfModalDoc[];
  } | null>(null);

  const availableModulos = useMemo(() => {
    const set = new Set<ServicioTecnicoModulo>();
    for (const r of reports) set.add(r.modulo);
    return Array.from(set);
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
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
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
    return date.toLocaleDateString("es-ES");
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

  const handleSaveOffline = async (
    e: React.MouseEvent,
    report: ClienteServicioTecnicoRow,
  ) => {
    e.stopPropagation();
    setOfflineCachingId(report.id);
    const url = `/api/portal/cliente/servicios-tecnicos/${report.id}/pdf`;
    const result = await cacheDocument(url, {
      type: "st-report",
      id: report.id,
      label: `${report.titulo}${report.osi ? ` (${report.osi})` : ""}`,
    });
    if (result.success) {
      setOfflineCached((prev) => new Set(prev).add(report.id));
      window.dispatchEvent(new Event("offline-docs-changed"));
    }
    setOfflineCachingId(null);
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex items-center gap-4">
          <div className="p-3 rounded-lg bg-orange-50 text-[#F5803E]">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <p className="font-bold text-gray-900 text-2xl">{reports.length}</p>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              Informes Disponibles
            </p>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex items-center gap-4">
          <div className="p-3 rounded-lg bg-emerald-50 text-emerald-600">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <p className="font-bold text-gray-900 text-2xl">
              {availableModulos.length}
            </p>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              Tipos de Evaluación
            </p>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex items-center gap-4">
          <div className="p-3 rounded-lg bg-blue-50 text-blue-600">
            <MapPin className="w-6 h-6" />
          </div>
          <div>
            <p className="font-bold text-gray-900 text-2xl">
              {availableSedes.length || 1}
            </p>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              {availableSedes.length === 1 ? "Sede Evaluada" : "Sedes Evaluadas"}
            </p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Filter className="w-4 h-4 text-gray-400" />
          <h3 className="text-sm font-semibold text-gray-700">
            Filtros — Servicios Técnicos
          </h3>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters({})}
              className="ml-auto bg-gray-100 hover:bg-gray-200 text-gray-600 px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1 transition-colors"
            >
              <X className="w-3 h-3" />
              Limpiar
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-600">
              Buscar informe / OSI / código
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={filters.searchTerm || ""}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    searchTerm: e.target.value || undefined,
                  }))
                }
                placeholder="Buscar..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-600">
              Tipo de Evaluación
            </label>
            <select
              value={filters.modulo || ""}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  modulo: (e.target.value || undefined) as
                    | ServicioTecnicoModulo
                    | undefined,
                }))
              }
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 bg-white"
            >
              <option value="">Todas las evaluaciones</option>
              {availableModulos.map((m) => (
                <option key={m} value={m}>
                  {MODULO_CONFIG[m]?.label || m}
                </option>
              ))}
            </select>
          </div>

          {showSedeFilter && availableSedes.length > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-600">Sede</label>
              <select
                value={filters.sedeId || ""}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sedeId: e.target.value ? Number(e.target.value) : undefined,
                  }))
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 bg-white"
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

          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-600">
              Fecha (desde / hasta)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={filters.dateFrom || ""}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    dateFrom: e.target.value || undefined,
                  }))
                }
                className="min-w-0 w-full px-2 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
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
                className="min-w-0 w-full px-2 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Reports List */}
      {filteredReports.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl py-16 flex flex-col items-center justify-center">
          <FileSearch className="w-12 h-12 text-gray-200 mb-4" />
          <p className="text-gray-500 text-sm">
            No se encontraron informes de Servicios Técnicos con los filtros aplicados.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold flex items-center gap-2 text-gray-900">
            <FileText className="w-5 h-5 text-[#F5803E]" />
            Informes de Higiene Ocupacional ({filteredReports.length})
          </h2>

          <div className="grid gap-4">
            {filteredReports.map((report) => {
              const cfg = MODULO_CONFIG[report.modulo] || MODULO_CONFIG.otro;
              const ModIcon = cfg.Icon;
              const downloadUrl = `/api/portal/cliente/servicios-tecnicos/${report.id}/pdf?download=true`;
              const isCached = offlineCached.has(report.id);

              return (
                <div
                  key={report.id}
                  onClick={() => handleOpenPdf(report)}
                  className="bg-white border border-gray-200 rounded-xl p-6 hover:shadow-md transition-shadow cursor-pointer"
                >
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div
                        className={`p-3 rounded-xl ${cfg.iconBg} ${cfg.iconText} shrink-0`}
                      >
                        <ModIcon className="w-6 h-6" />
                      </div>
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${cfg.badgeClass}`}
                          >
                            {cfg.label}
                          </span>
                          {report.osi && (
                            <span className="text-xs font-bold uppercase tracking-wider bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                              {report.osi}
                            </span>
                          )}
                          {report.codigo_evaluacion && (
                            <span className="text-xs font-mono text-gray-500">
                              {report.codigo_evaluacion}
                            </span>
                          )}
                        </div>

                        <h3 className="text-lg font-bold text-gray-900">
                          {report.titulo}
                        </h3>

                        <div className="flex flex-wrap gap-4 text-sm text-gray-600">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-4 h-4 text-gray-400" />
                            <span>{formatDate(report.fecha_medicion)}</span>
                          </div>
                          {report.sede_nombre && (
                            <div className="flex items-center gap-1.5">
                              <MapPin className="w-4 h-4 text-gray-400" />
                              <span>{report.sede_nombre}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2 sm:shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenPdf(report)}
                        className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-medium rounded-md bg-orange-600 hover:bg-orange-700 text-white transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Ver Informe PDF
                      </button>

                      <a
                        href={downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-md bg-gray-700 hover:bg-gray-800 text-white transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Descargar
                      </a>

                      <button
                        type="button"
                        onClick={(e) => handleSaveOffline(e, report)}
                        disabled={offlineCachingId === report.id}
                        className="h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50"
                        title="Guardar informe para acceso sin conexión"
                      >
                        {offlineCachingId === report.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isCached ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <CloudDownload className="w-3.5 h-3.5" />
                        )}
                        {isCached ? "Offline" : "Guardar"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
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
