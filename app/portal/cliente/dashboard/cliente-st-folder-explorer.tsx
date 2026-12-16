"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronRight,
  Download,
  Eye,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Home,
  Loader2,
  MapPin,
  Presentation,
  Search,
  X,
} from "lucide-react";
import type { StArchivoRow, StCarpetaRow } from "@/types";
import {
  getClienteStFolderContents,
  type ClienteStFolderContents,
} from "@/app/actions/st-documentos-cliente";
import {
  formatFileSize,
  formatMesServicioLabel,
  getFileCategory,
  isInlinePreviewable,
  isMonthFolderName,
  type StFileCategory,
} from "@/lib/st-documentos-utils";
import { ClientePdfModal, type ClientePdfModalDoc } from "./cliente-pdf-modal";

interface PinnedMainPdf {
  id: string;
  label: string;
  url: string;
  downloadUrl: string;
}

interface ClienteStFolderExplorerProps {
  initialFolderId?: string | null;
  reporteId?: string | null;
  initialRootFolders?: StCarpetaRow[];
  availableSedes?: { id: number; nombre: string }[];
  showSedeFilter?: boolean;
  pinnedMainPdf?: PinnedMainPdf | null;
  title?: string;
  subtitle?: string;
  onClose?: () => void;
}

function getMonthTileDisplay(nombre: string): {
  year: string;
  monthLabel: string;
  extraLabel: string | null;
} | null {
  const mesKey = isMonthFolderName(nombre);
  if (!mesKey) return null;
  const [year] = mesKey.split("-");
  const fullLabel = formatMesServicioLabel(mesKey, false);
  const monthOnly = fullLabel.replace(/\s+\d{4}$/, "") || fullLabel;
  const remainder = nombre
    .slice(mesKey.length)
    .replace(/^[\s—\-_:]+/, "")
    .trim();
  const isRedundantSuffix =
    !remainder ||
    remainder.toLowerCase() === monthOnly.toLowerCase() ||
    remainder.toLowerCase() === fullLabel.toLowerCase();

  return {
    year,
    monthLabel: monthOnly,
    extraLabel: isRedundantSuffix ? null : remainder,
  };
}

function FileCategoryIcon({
  category,
  className = "w-5 h-5",
}: {
  category: StFileCategory;
  className?: string;
}) {
  switch (category) {
    case "pdf":
      return <FileText className={`${className} text-rose-600`} />;
    case "image":
      return <FileImage className={`${className} text-violet-600`} />;
    case "spreadsheet":
      return <FileSpreadsheet className={`${className} text-emerald-600`} />;
    case "presentation":
      return <Presentation className={`${className} text-orange-600`} />;
    case "document":
      return <FileText className={`${className} text-blue-600`} />;
    case "archive":
      return <Archive className={`${className} text-amber-600`} />;
    default:
      return <File className={`${className} text-slate-500`} />;
  }
}

function fileCategoryBadge(category: StFileCategory): {
  label: string;
  cls: string;
} {
  switch (category) {
    case "pdf":
      return { label: "PDF", cls: "bg-rose-50 text-rose-700 border-rose-200/80" };
    case "image":
      return { label: "Imagen", cls: "bg-violet-50 text-violet-700 border-violet-200/80" };
    case "spreadsheet":
      return { label: "Excel", cls: "bg-emerald-50 text-emerald-700 border-emerald-200/80" };
    case "presentation":
      return { label: "Presentación", cls: "bg-orange-50 text-orange-700 border-orange-200/80" };
    case "document":
      return { label: "Documento", cls: "bg-blue-50 text-blue-700 border-blue-200/80" };
    case "archive":
      return { label: "Archivo", cls: "bg-amber-50 text-amber-700 border-amber-200/80" };
    default:
      return { label: "Archivo", cls: "bg-slate-100 text-slate-600 border-slate-200/80" };
  }
}

export function ClienteStFolderExplorer({
  initialFolderId = null,
  reporteId = null,
  initialRootFolders,
  availableSedes = [],
  showSedeFilter = false,
  pinnedMainPdf = null,
  title,
  subtitle,
  onClose,
}: ClienteStFolderExplorerProps) {
  const [activeFolderId, setActiveFolderId] = useState<string | null>(initialFolderId);
  const [contents, setContents] = useState<ClienteStFolderContents | null>(
    initialRootFolders && !initialFolderId && !reporteId
      ? {
          currentFolder: null,
          breadcrumbs: [],
          subfolders: initialRootFolders,
          files: [],
        }
      : null,
  );
  const [loading, setLoading] = useState<boolean>(
    !(initialRootFolders && !initialFolderId && !reporteId),
  );
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSedeId, setSelectedSedeId] = useState<number | "">("");
  const [selectedMes, setSelectedMes] = useState<string>("");

  const [pdfModal, setPdfModal] = useState<{
    title: string;
    documents: ClientePdfModalDoc[];
  } | null>(null);
  const [imagePreview, setImagePreview] = useState<{
    name: string;
    url: string;
    downloadUrl: string;
  } | null>(null);

  const navigateToFolder = (folderId: string | null) => {
    setActiveFolderId(folderId);
    if (!folderId && !reporteId && initialRootFolders) {
      setContents({
        currentFolder: null,
        breadcrumbs: [],
        subfolders: initialRootFolders,
        files: [],
      });
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
  };

  useEffect(() => {
    if (!activeFolderId && !reporteId && initialRootFolders) {
      return;
    }
    let cancelled = false;
    getClienteStFolderContents({
      folderId: activeFolderId,
      reporteId: activeFolderId ? null : reporteId,
    }).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setError(res.error);
      } else if (res.data) {
        setContents(res.data);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeFolderId, reporteId, initialRootFolders]);

  const handleOpenFile = (file: StArchivoRow) => {
    const baseUrl = `/api/portal/cliente/servicios-tecnicos/archivos/${file.id}`;
    const downloadUrl = `${baseUrl}?download=true`;
    const category = getFileCategory(file.mime_type, file.nombre);

    if (category === "pdf") {
      setPdfModal({
        title: file.nombre,
        documents: [
          {
            id: file.id,
            label: file.nombre,
            url: baseUrl,
            downloadUrl,
            icon: "file",
          },
        ],
      });
      return;
    }

    if (category === "image") {
      setImagePreview({
        name: file.nombre,
        url: baseUrl,
        downloadUrl,
      });
      return;
    }

    window.open(downloadUrl, "_blank", "noopener,noreferrer");
  };

  const currentFolder = contents?.currentFolder ?? null;
  const breadcrumbs = contents?.breadcrumbs ?? [];
  const rawSubfolders = useMemo(
    () => contents?.subfolders ?? [],
    [contents?.subfolders],
  );
  const rawFiles = useMemo(() => contents?.files ?? [], [contents?.files]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const f of rawSubfolders) {
      const m = isMonthFolderName(f.nombre) || f.mes_servicio;
      if (m) set.add(m);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rawSubfolders]);

  const subfolders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rawSubfolders.filter((f) => {
      if (selectedSedeId !== "") {
        const sid = Number(selectedSedeId);
        const matchesDirect = f.id_sede === sid;
        const matchesChild =
          Array.isArray(f.available_sede_ids) &&
          f.available_sede_ids.includes(sid);
        if (!matchesDirect && !matchesChild) return false;
      }
      if (selectedMes) {
        const fm = isMonthFolderName(f.nombre) || f.mes_servicio;
        if (fm !== selectedMes) return false;
      }
      if (!q) return true;
      return (
        f.nombre.toLowerCase().includes(q) ||
        (f.osi && f.osi.toLowerCase().includes(q)) ||
        (f.sede_nombre && f.sede_nombre.toLowerCase().includes(q))
      );
    });
  }, [rawSubfolders, searchTerm, selectedSedeId, selectedMes]);

  const sedeNameMap = useMemo(
    () => new Map(availableSedes.map((s) => [s.id, s.nombre])),
    [availableSedes],
  );

  const monthFolders = useMemo(
    () => subfolders.filter((f) => Boolean(isMonthFolderName(f.nombre))),
    [subfolders],
  );

  const otherFolders = useMemo(
    () => subfolders.filter((f) => !isMonthFolderName(f.nombre)),
    [subfolders],
  );

  const files = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rawFiles;
    return rawFiles.filter((f) => f.nombre.toLowerCase().includes(q));
  }, [rawFiles, searchTerm]);

  const isAtRoot = !activeFolderId;
  const showFilterBar =
    !reporteId &&
    (rawSubfolders.length > 1 ||
      rawFiles.length > 3 ||
      (showSedeFilter && availableSedes.length > 1) ||
      availableMonths.length > 1);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
        <div className="min-w-0">
          {title && (
            <h3 className="text-base font-semibold text-slate-900 truncate">
              {title}
            </h3>
          )}
          {subtitle && (
            <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>
          )}
          {/* Breadcrumbs */}
          <nav
            aria-label="Ruta de carpeta"
            className="flex flex-wrap items-center gap-1 mt-2 text-xs"
          >
            <button
              type="button"
              onClick={() => navigateToFolder(null)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                isAtRoot
                  ? "bg-orange-50 text-[#EA580C] font-semibold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>{reporteId ? "Evaluación" : "Carpetas"}</span>
            </button>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={crumb.id} className="inline-flex items-center gap-1">
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  <button
                    type="button"
                    onClick={() => navigateToFolder(crumb.id)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      isLast
                        ? "bg-orange-50 text-[#EA580C] font-semibold"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {crumb.nombre}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {currentFolder && (
            <a
              href={`/api/portal/cliente/servicios-tecnicos/carpetas/${currentFolder.id}/zip`}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
            >
              <Archive className="w-3.5 h-3.5 text-amber-600" />
              <span>Descargar carpeta (ZIP)</span>
            </a>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar explorador"
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar (Search + Sede + Month) */}
      {showFilterBar && (
        <div className="px-5 py-3 border-b border-slate-100 bg-white grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="relative md:col-span-6">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar OSI, carpeta, sede o archivo..."
              className="w-full h-9 pl-9 pr-8 text-xs text-slate-900 bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-orange-400"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {showSedeFilter && availableSedes.length > 1 && (
            <div className="md:col-span-3">
              <select
                value={selectedSedeId}
                onChange={(e) =>
                  setSelectedSedeId(e.target.value ? Number(e.target.value) : "")
                }
                className="w-full h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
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

          {availableMonths.length > 0 && (
            <div
              className={
                showSedeFilter && availableSedes.length > 1
                  ? "md:col-span-3"
                  : "md:col-span-6"
              }
            >
              <select
                value={selectedMes}
                onChange={(e) => setSelectedMes(e.target.value)}
                className="w-full h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
              >
                <option value="">Todos los meses</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMesServicioLabel(m, false)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className="p-5 space-y-4">
        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#EA580C]" />
            <span className="text-xs font-medium">Cargando documentos...</span>
          </div>
        ) : error ? (
          <div className="py-10 text-center text-sm text-rose-600">{error}</div>
        ) : (
          <>
            {/* Pinned Main Generated PDF */}
            {pinnedMainPdf && isAtRoot && (
              <div className="rounded-xl border border-orange-200/80 bg-orange-50/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white border border-orange-200/70 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5 text-[#EA580C]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-orange-100 text-[#EA580C]">
                        Informe Principal
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                      {pinnedMainPdf.label}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setPdfModal({
                        title: pinnedMainPdf.label,
                        documents: [
                          {
                            id: pinnedMainPdf.id,
                            label: pinnedMainPdf.label,
                            url: pinnedMainPdf.url,
                            downloadUrl: pinnedMainPdf.downloadUrl,
                            icon: "file",
                          },
                        ],
                      })
                    }
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver PDF</span>
                  </button>
                  <a
                    href={pinnedMainPdf.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar</span>
                  </a>
                </div>
              </div>
            )}

            {/* Subfolders Grid */}
            {subfolders.length > 0 && (
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Carpetas ({subfolders.length})
                </p>

                {monthFolders.length > 0 && (
                  <div className="grid grid-cols-1 min-[460px]:grid-cols-2 sm:grid-cols-3 gap-3">
                    {monthFolders.map((folder) => {
                      const tile = getMonthTileDisplay(folder.nombre);
                      const resolvedSedes = (folder.available_sede_ids || [])
                        .map((id) => sedeNameMap.get(id))
                        .filter((name): name is string => Boolean(name));
                      const sedeBadges =
                        resolvedSedes.length > 0
                          ? resolvedSedes
                          : folder.sede_nombre
                            ? [folder.sede_nombre]
                            : [];
                      const visibleSedes = sedeBadges.slice(0, 3);
                      const extraSedesCount = sedeBadges.length - visibleSedes.length;

                      return (
                        <button
                          key={folder.id}
                          type="button"
                          onClick={() => navigateToFolder(folder.id)}
                          title={folder.nombre}
                          className="group text-left relative pt-2.5 cursor-pointer focus:outline-none min-w-0 flex flex-col h-full"
                        >
                          {/* Folder Top Tab Silhouette */}
                          <div className="w-2/5 h-3 bg-amber-200/90 group-hover:bg-orange-300/90 rounded-t-lg border-t border-x border-amber-300/80 group-hover:border-orange-400/80 transition-colors ml-0.5 shrink-0" />
                          {/* Paper Peek Accent */}
                          <div className="absolute top-2 right-3 left-10 h-2.5 bg-white rounded-t-sm border border-slate-200/90 shadow-2xs group-hover:-translate-y-0.5 transition-transform" />
                          {/* Folder Main Body */}
                          <div className="relative flex-1 w-full flex flex-col justify-between rounded-b-xl rounded-tr-xl border border-amber-200/90 group-hover:border-orange-400 bg-gradient-to-b from-amber-50/70 via-white to-white p-3 shadow-2xs group-hover:shadow-md transition-all">
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  {tile ? (
                                    <>
                                      <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#EA580C] bg-orange-100/90 px-1.5 py-0.5 rounded">
                                        {tile.year}
                                      </span>
                                      <p className="text-sm font-bold text-slate-900 group-hover:text-[#EA580C] transition-colors mt-1 truncate">
                                        {tile.monthLabel}
                                      </p>
                                      {tile.extraLabel && (
                                        <p className="text-[11px] text-slate-500 truncate">
                                          {tile.extraLabel}
                                        </p>
                                      )}
                                    </>
                                  ) : (
                                    <p className="text-sm font-bold text-slate-900 group-hover:text-[#EA580C] transition-colors truncate">
                                      {folder.nombre}
                                    </p>
                                  )}
                                </div>
                                <div className="w-7 h-7 rounded-lg bg-amber-100/80 group-hover:bg-orange-100 text-amber-700 group-hover:text-[#EA580C] flex items-center justify-center transition-colors shrink-0">
                                  <Folder className="w-4 h-4" />
                                </div>
                              </div>

                              {visibleSedes.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-2">
                                  {visibleSedes.map((sede) => (
                                    <span
                                      key={sede}
                                      className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-1.5 py-0.5 rounded leading-none"
                                    >
                                      <MapPin className="w-2.5 h-2.5 shrink-0" />
                                      <span className="truncate max-w-[110px]">{sede}</span>
                                    </span>
                                  ))}
                                  {extraSedesCount > 0 && (
                                    <span className="text-[10px] font-semibold bg-emerald-50/70 text-emerald-700 border border-emerald-200/70 px-1.5 py-0.5 rounded leading-none">
                                      +{extraSedesCount}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="truncate">
                                {(folder.subfolder_count ?? 0) > 0 && (
                                  <>
                                    <strong className="text-slate-700">
                                      {folder.subfolder_count}
                                    </strong>{" "}
                                    {folder.subfolder_count === 1 ? "carpeta" : "carpetas"} ·{" "}
                                  </>
                                )}
                                <strong className="text-slate-700">
                                  {folder.file_count ?? 0}
                                </strong>{" "}
                                {(folder.file_count ?? 0) === 1 ? "archivo" : "archivos"}
                              </span>
                              {(folder.total_size_bytes ?? 0) > 0 && (
                                <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                  {formatFileSize(folder.total_size_bytes)}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {otherFolders.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {otherFolders.map((folder) => (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => navigateToFolder(folder.id)}
                        className="text-left group rounded-xl border border-slate-200/80 bg-white hover:border-orange-300 hover:bg-orange-50/20 p-3.5 transition-all flex items-start gap-3 cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-xl border bg-amber-50 border-amber-200/70 text-amber-600 group-hover:bg-orange-50 group-hover:text-[#EA580C] group-hover:border-orange-200/70 flex items-center justify-center shrink-0 transition-colors">
                          <Folder className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-sm font-semibold text-slate-900 break-words leading-snug group-hover:text-[#EA580C] transition-colors"
                            title={folder.nombre}
                          >
                            {folder.nombre}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-1">
                            {(folder.subfolder_count ?? 0) > 0 && (
                              <span>
                                {folder.subfolder_count}{" "}
                                {folder.subfolder_count === 1 ? "carpeta" : "carpetas"} •
                              </span>
                            )}
                            <span>
                              {folder.file_count ?? 0}{" "}
                              {(folder.file_count ?? 0) === 1 ? "archivo" : "archivos"}
                            </span>
                            {(folder.total_size_bytes ?? 0) > 0 && (
                              <span>• {formatFileSize(folder.total_size_bytes)}</span>
                            )}
                          </div>

                          {(folder.sede_nombre || folder.osi || folder.mes_servicio) && (
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {folder.sede_nombre && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-1.5 py-0.5 rounded">
                                  <MapPin className="w-2.5 h-2.5" />
                                  {folder.sede_nombre}
                                </span>
                              )}
                              {folder.osi && (
                                <span className="text-[10px] font-mono font-semibold bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                                  {folder.osi}
                                </span>
                              )}
                              {folder.mes_servicio && (
                                <span className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                                  {formatMesServicioLabel(folder.mes_servicio, true)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Files List */}
            {files.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Archivos ({files.length})
                </p>
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                  {files.map((file) => {
                    const category = getFileCategory(file.mime_type, file.nombre);
                    const badge = fileCategoryBadge(category);
                    const canPreview = isInlinePreviewable(file.mime_type, file.nombre);
                    const downloadUrl = `/api/portal/cliente/servicios-tecnicos/archivos/${file.id}?download=true`;

                    return (
                      <div
                        key={file.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200/70 flex items-center justify-center shrink-0">
                            <FileCategoryIcon category={category} className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {file.nombre}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                              <span
                                className={`px-1.5 py-0.2 rounded border text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="font-mono">
                                {formatFileSize(file.size_bytes)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {canPreview && (
                            <button
                              type="button"
                              onClick={() => handleOpenFile(file)}
                              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-orange-200/70 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Ver</span>
                            </button>
                          )}
                          <a
                            href={downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5 text-slate-500" />
                            <span>Descargar</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {subfolders.length === 0 && files.length === 0 && !pinnedMainPdf && (
              <div className="py-10 flex flex-col items-center justify-center text-center text-slate-500">
                <FolderOpen className="w-9 h-9 text-slate-300 mb-2" />
                <p className="text-sm font-medium text-slate-600">
                  No se encontraron carpetas o archivos con los filtros actuales.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Inline PDF Modal */}
      {pdfModal && (
        <ClientePdfModal
          isOpen={!!pdfModal}
          onClose={() => setPdfModal(null)}
          title={pdfModal.title}
          documents={pdfModal.documents}
          initialDocId={pdfModal.documents[0]?.id}
        />
      )}

      {/* Inline Image Lightbox */}
      {imagePreview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setImagePreview(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {imagePreview.name}
              </p>
              <div className="flex items-center gap-2">
                <a
                  href={imagePreview.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar</span>
                </a>
                <button
                  type="button"
                  onClick={() => setImagePreview(null)}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-950/95 flex-1 overflow-auto flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview.url}
                alt={imagePreview.name}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
