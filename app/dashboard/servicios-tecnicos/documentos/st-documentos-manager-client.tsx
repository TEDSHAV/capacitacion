"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  FolderUp,
  HardDrive,
  Home,
  Link2,
  Loader2,
  Lock,
  Presentation,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { StArchivoRow, StCarpetaRow, StShareLinkRow } from "@/types";
import {
  createAdminStFolder,
  createAdminStShareLink,
  getAdminStEmpresaContents,
  revokeAdminStShareLink,
  softDeleteAdminStFile,
  toggleAdminStFolderVisibility,
  type StAdminEmpresaOption,
  type StAdminReporteOption,
  type StStorageSummary,
} from "@/app/actions/st-documentos-admin";
import {
  formatFileSize,
  getFileCategory,
  type StFileCategory,
} from "@/lib/st-documentos-utils";

const DIRECT_PRESIGN_THRESHOLD_BYTES = 20 * 1024 * 1024; // 20 MB

interface UploadItem {
  file: File;
  relativePath: string;
}

interface StDocumentosManagerClientProps {
  empresas: StAdminEmpresaOption[];
  initialStorageSummary: StStorageSummary;
}

function FileIcon({ category }: { category: StFileCategory }) {
  switch (category) {
    case "pdf":
      return <FileText className="w-4 h-4 text-rose-600" />;
    case "image":
      return <FileImage className="w-4 h-4 text-violet-600" />;
    case "spreadsheet":
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600" />;
    case "presentation":
      return <Presentation className="w-4 h-4 text-orange-600" />;
    case "document":
      return <FileText className="w-4 h-4 text-blue-600" />;
    case "archive":
      return <Archive className="w-4 h-4 text-amber-600" />;
    default:
      return <File className="w-4 h-4 text-slate-500" />;
  }
}

/** Recursively traverse dropped FileSystemEntry items to preserve full folder structure. */
async function collectDroppedFiles(
  dataTransfer: DataTransfer,
): Promise<UploadItem[]> {
  const results: UploadItem[] = [];
  const items = Array.from(dataTransfer.items || []);

  const readEntry = async (
    entry: FileSystemEntry,
    prefix: string,
  ): Promise<void> => {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      const file = await new Promise<File>((resolve, reject) =>
        fileEntry.file(resolve, reject),
      );
      if (file.name === ".DS_Store" || file.name === "Thumbs.db") return;
      results.push({
        file,
        relativePath: prefix ? `${prefix}/${file.name}` : file.name,
      });
    } else if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;

      // readEntries may return batches of 100, loop until empty
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (batch.length === 0) break;
        for (const child of batch) {
          await readEntry(child, nextPrefix);
        }
      }
    }
  };

  let usedEntries = false;
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry) {
      usedEntries = true;
      await readEntry(entry, "");
    }
  }

  if (!usedEntries) {
    for (const file of Array.from(dataTransfer.files || [])) {
      results.push({ file, relativePath: file.name });
    }
  }

  return results;
}

export function StDocumentosManagerClient({
  empresas,
  initialStorageSummary,
}: StDocumentosManagerClientProps) {
  const [selectedEmpresaId, setSelectedEmpresaId] = useState<number>(
    empresas[0]?.id || 0,
  );
  const [empresaSearch, setEmpresaSearch] = useState("");
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; nombre: string }[]>([]);
  const [subfolders, setSubfolders] = useState<StCarpetaRow[]>([]);
  const [files, setFiles] = useState<StArchivoRow[]>([]);
  const [reportes, setReportes] = useState<StAdminReporteOption[]>([]);
  const [shareLinks, setShareLinks] = useState<StShareLinkRow[]>([]);

  // New folder modal
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderOsi, setNewFolderOsi] = useState("");
  const [newFolderModulo, setNewFolderModulo] = useState("");
  const [newFolderReporteId, setNewFolderReporteId] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Share link modal
  const [shareTarget, setShareTarget] = useState<{
    type: "carpeta" | "archivo";
    id: string;
    name: string;
  } | null>(null);
  const [shareTitle, setShareTitle] = useState("");
  const [shareExpires, setShareExpires] = useState("");
  const [sharePassword, setSharePassword] = useState("");
  const [creatingShare, setCreatingShare] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Upload progress state
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
    dedupCount: number;
    optimizedCount: number;
    errors: string[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const refreshContents = useCallback(
    async (empresaId: number, folderId: string | null) => {
      if (!empresaId) return;
      setLoading(true);
      const res = await getAdminStEmpresaContents({ empresaId, folderId });
      setBreadcrumbs(res.breadcrumbs);
      setSubfolders(res.subfolders);
      setFiles(res.files);
      setReportes(res.reportes);
      setShareLinks(res.shareLinks);
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    void refreshContents(selectedEmpresaId, activeFolderId);
  }, [selectedEmpresaId, activeFolderId, refreshContents]);

  const filteredEmpresas = empresas.filter((e) => {
    const q = empresaSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      e.razon_social.toLowerCase().includes(q) ||
      (e.rif || "").toLowerCase().includes(q)
    );
  });

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpresaId || !newFolderName.trim()) return;
    setCreatingFolder(true);
    const res = await createAdminStFolder({
      empresaId: selectedEmpresaId,
      parentId: activeFolderId,
      idReporte: !activeFolderId && newFolderReporteId ? newFolderReporteId : null,
      nombre: newFolderName.trim(),
      osi: newFolderOsi.trim() || null,
      modulo: newFolderModulo || null,
      visibleCliente: true,
    });
    setCreatingFolder(false);
    if (!res.error) {
      setNewFolderOpen(false);
      setNewFolderName("");
      setNewFolderOsi("");
      setNewFolderModulo("");
      setNewFolderReporteId("");
      await refreshContents(selectedEmpresaId, activeFolderId);
    }
  };

  const runUploads = async (items: UploadItem[]) => {
    if (!selectedEmpresaId || items.length === 0) return;

    const progress = {
      done: 0,
      total: items.length,
      currentName: items[0].relativePath,
      dedupCount: 0,
      optimizedCount: 0,
      errors: [] as string[],
    };
    setUploadProgress({ ...progress });

    for (const item of items) {
      progress.currentName = item.relativePath;
      setUploadProgress({ ...progress });

      try {
        // Large files (>20MB) uploaded inside an existing folder use direct-to-B2 presigned PUT
        const isNested = item.relativePath.includes("/");
        if (
          item.file.size > DIRECT_PRESIGN_THRESHOLD_BYTES &&
          activeFolderId &&
          !isNested
        ) {
          const presignRes = await fetch("/api/st-documentos/presign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "presign",
              empresaId: selectedEmpresaId,
              filename: item.file.name,
              mimeType: item.file.type,
            }),
          });
          if (!presignRes.ok) throw new Error("No se pudo generar URL de carga");
          const presign = await presignRes.json();

          const putRes = await fetch(presign.url, {
            method: "PUT",
            headers: { "Content-Type": presign.contentType },
            body: item.file,
          });
          if (!putRes.ok) throw new Error("Error subiendo archivo grande a B2");

          const confirmRes = await fetch("/api/st-documentos/presign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "confirm",
              empresaId: selectedEmpresaId,
              carpetaId: activeFolderId,
              filename: item.file.name,
              mimeType: presign.contentType,
              sizeBytes: item.file.size,
              bucket: presign.bucket,
              key: presign.key,
              visibleCliente: true,
            }),
          });
          if (!confirmRes.ok) throw new Error("Error registrando archivo");
        } else {
          const fd = new FormData();
          fd.append("file", item.file);
          fd.append("empresaId", String(selectedEmpresaId));
          if (activeFolderId) fd.append("carpetaId", activeFolderId);
          fd.append("relativePath", item.relativePath);
          fd.append("visibleCliente", "true");

          const res = await fetch("/api/st-documentos/upload", {
            method: "POST",
            body: fd,
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(json.error || "Error subiendo archivo");
          }
          if (json.deduplicated) progress.dedupCount++;
          if (json.imageOptimized) progress.optimizedCount++;
        }
      } catch (err) {
        progress.errors.push(
          `${item.relativePath}: ${err instanceof Error ? err.message : "Error"}`,
        );
      }

      progress.done++;
      setUploadProgress({ ...progress });
    }

    await refreshContents(selectedEmpresaId, activeFolderId);
    if (progress.errors.length === 0) {
      setTimeout(() => setUploadProgress(null), 3000);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const items = await collectDroppedFiles(e.dataTransfer);
    await runUploads(items);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    const items: UploadItem[] = picked
      .filter((f) => f.name !== ".DS_Store" && f.name !== "Thumbs.db")
      .map((f) => ({
        file: f,
        relativePath:
          (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
          f.name,
      }));
    await runUploads(items);
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareTarget || !selectedEmpresaId) return;
    setCreatingShare(true);
    const res = await createAdminStShareLink({
      empresaId: selectedEmpresaId,
      carpetaId: shareTarget.type === "carpeta" ? shareTarget.id : null,
      archivoId: shareTarget.type === "archivo" ? shareTarget.id : null,
      titulo: shareTitle.trim() || shareTarget.name,
      expiresAt: shareExpires || null,
      password: sharePassword.trim() || null,
    });
    setCreatingShare(false);
    if (!res.error && res.link) {
      setShareTarget(null);
      setShareTitle("");
      setShareExpires("");
      setSharePassword("");
      await refreshContents(selectedEmpresaId, activeFolderId);
      const fullUrl = `${window.location.origin}/compartido/${res.link.token}`;
      await navigator.clipboard?.writeText(fullUrl).catch(() => {});
      setCopiedToken(res.link.token);
      setTimeout(() => setCopiedToken(null), 3000);
    }
  };

  const handleCopyLink = async (token: string) => {
    const fullUrl = `${window.location.origin}/compartido/${token}`;
    await navigator.clipboard?.writeText(fullUrl).catch(() => {});
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Header + Storage Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#EA580C]">
            Servicios Técnicos
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Gestor de Documentos y Carpetas Compartidas
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Sube carpetas de evaluaciones u OSIs conservando su estructura. Todo lo
            visible aparece automáticamente en el Portal de Clientes.
          </p>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 flex items-center gap-4 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200/70 text-[#EA580C] flex items-center justify-center">
            <HardDrive className="w-5 h-5" />
          </div>
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-slate-900">
              {formatFileSize(initialStorageSummary.uniqueB2Bytes)} en B2{" "}
              <span className="font-normal text-slate-500">
                ({initialStorageSummary.totalFiles} archivos)
              </span>
            </p>
            <p className="text-slate-500">
              Ahorrado por deduplicación:{" "}
              <span className="font-semibold text-emerald-700">
                {formatFileSize(initialStorageSummary.savedBytes)}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Company Selector */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="sm:w-64">
          <input
            type="text"
            value={empresaSearch}
            onChange={(e) => setEmpresaSearch(e.target.value)}
            placeholder="Filtrar empresa..."
            className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-orange-400"
          />
        </div>
        <select
          value={selectedEmpresaId}
          onChange={(e) => {
            setSelectedEmpresaId(Number(e.target.value));
            setActiveFolderId(null);
          }}
          className="flex-1 h-10 px-3 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
        >
          {filteredEmpresas.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.razon_social} {emp.rif ? `(${emp.rif})` : ""}
            </option>
          ))}
        </select>
      </div>

      {/* Main Explorer + Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`bg-white rounded-2xl border transition-all overflow-hidden ${
          isDragging
            ? "border-[#EA580C] ring-4 ring-orange-500/15 bg-orange-50/20"
            : "border-slate-200/80"
        }`}
      >
        {/* Toolbar */}
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
          {/* Breadcrumbs */}
          <nav className="flex flex-wrap items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveFolderId(null)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg cursor-pointer ${
                !activeFolderId
                  ? "bg-orange-50 text-[#EA580C] font-semibold"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>Raíz de Empresa</span>
            </button>
            {breadcrumbs.map((b, idx) => (
              <div key={b.id} className="inline-flex items-center gap-1">
                <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                <button
                  type="button"
                  onClick={() => setActiveFolderId(b.id)}
                  className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
                    idx === breadcrumbs.length - 1
                      ? "bg-orange-50 text-[#EA580C] font-semibold"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {b.nombre}
                </button>
              </div>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-amber-600" />
              <span>Nueva Carpeta</span>
            </button>

            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-orange-200/80 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" />
              <span>Subir Carpeta</span>
            </button>

            {activeFolderId && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold bg-[#EA580C] hover:bg-orange-600 text-white cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Subir Archivos</span>
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFilePick}
              className="hidden"
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              // @ts-expect-error webkitdirectory is supported in Chromium/Firefox/Safari
              webkitdirectory=""
              directory=""
              onChange={handleFilePick}
              className="hidden"
            />
          </div>
        </div>

        {/* Upload progress banner */}
        {uploadProgress && (
          <div className="px-5 py-3 bg-orange-50/70 border-b border-orange-200/70 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2 font-medium text-orange-900">
              <span className="truncate">
                Subiendo ({uploadProgress.done}/{uploadProgress.total}):{" "}
                {uploadProgress.currentName}
              </span>
              <span className="shrink-0 text-emerald-700">
                {uploadProgress.dedupCount > 0 &&
                  `${uploadProgress.dedupCount} deduplicados • `}
                {uploadProgress.optimizedCount > 0 &&
                  `${uploadProgress.optimizedCount} imágenes comprimidas`}
              </span>
            </div>
            <div className="w-full h-1.5 bg-orange-200/70 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#EA580C] transition-all"
                style={{
                  width: `${Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100)}%`,
                }}
              />
            </div>
            {uploadProgress.errors.length > 0 && (
              <p className="text-rose-700">
                Errores ({uploadProgress.errors.length}):{" "}
                {uploadProgress.errors[0]}
              </p>
            )}
          </div>
        )}

        {/* Body */}
        <div className="p-5 space-y-5">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#EA580C]" />
            </div>
          ) : (
            <>
              {/* Folders */}
              {subfolders.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {subfolders.map((folder) => (
                    <div
                      key={folder.id}
                      className="rounded-xl border border-slate-200/80 hover:border-orange-300 bg-white p-3.5 transition-all flex items-start justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveFolderId(folder.id)}
                        className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                          <Folder className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {folder.nombre}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {folder.file_count ?? 0} archivos •{" "}
                            {formatFileSize(folder.total_size_bytes)}
                          </p>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {folder.osi && (
                              <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                {folder.osi}
                              </span>
                            )}
                            {folder.id_reporte && (
                              <span className="text-[10px] bg-orange-50 text-[#EA580C] px-1.5 py-0.5 rounded font-medium">
                                Vinculada a evaluación
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={
                            folder.visible_cliente
                              ? "Visible en Portal Cliente"
                              : "Oculta para clientes"
                          }
                          onClick={async () => {
                            await toggleAdminStFolderVisibility(
                              folder.id,
                              !folder.visible_cliente,
                            );
                            await refreshContents(selectedEmpresaId, activeFolderId);
                          }}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            folder.visible_cliente
                              ? "text-emerald-600 hover:bg-emerald-50"
                              : "text-slate-400 hover:bg-slate-100"
                          }`}
                        >
                          {folder.visible_cliente ? (
                            <Eye className="w-4 h-4" />
                          ) : (
                            <EyeOff className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          title="Crear enlace compartido"
                          onClick={() => {
                            setShareTarget({
                              type: "carpeta",
                              id: folder.id,
                              name: folder.nombre,
                            });
                            setShareTitle(folder.nombre);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#EA580C] hover:bg-orange-50 cursor-pointer"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Files */}
              {files.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                  {files.map((file) => {
                    const cat = getFileCategory(file.mime_type, file.nombre);
                    return (
                      <div
                        key={file.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200/70 flex items-center justify-center shrink-0">
                            <FileIcon category={cat} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {file.nombre}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {formatFileSize(file.size_bytes)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            title="Compartir archivo"
                            onClick={() => {
                              setShareTarget({
                                type: "archivo",
                                id: file.id,
                                name: file.nombre,
                              });
                              setShareTitle(file.nombre);
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#EA580C] hover:bg-orange-50 cursor-pointer"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Eliminar archivo"
                            onClick={async () => {
                              await softDeleteAdminStFile(file.id);
                              await refreshContents(selectedEmpresaId, activeFolderId);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Drag-and-drop hint */}
              <div className="border border-dashed border-slate-300 rounded-xl py-8 px-4 text-center text-xs text-slate-500">
                <FolderUp className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                <p className="font-medium text-slate-700">
                  Arrastra aquí una carpeta completa (OSI / Evaluación) o archivos
                  sueltos
                </p>
                <p className="mt-1">
                  Las subcarpetas se recrean automáticamente. Las imágenes grandes
                  se comprimen y los archivos repetidos se deduplican en Backblaze B2.
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Active Share Links Table */}
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#EA580C]" />
            <h2 className="text-sm font-semibold text-slate-900">
              Enlaces Compartidos ({shareLinks.length})
            </h2>
          </div>
        </div>

        {shareLinks.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            No hay enlaces compartidos para esta empresa todavía.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {shareLinks.map((link) => {
              const isRevoked = Boolean(link.revoked_at);
              const isExpired =
                Boolean(link.expires_at) &&
                new Date(link.expires_at!).getTime() < Date.now();
              const isActive = !isRevoked && !isExpired;

              return (
                <div
                  key={link.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {link.titulo || link.target_name}
                      </span>
                      {link.has_password && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                          <Lock className="w-3 h-3" /> Con clave
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {isRevoked
                          ? "Revocado"
                          : isExpired
                            ? "Expirado"
                            : "Activo"}
                      </span>
                    </div>
                    <p className="text-slate-500">
                      {link.expires_at
                        ? `Expira: ${new Date(link.expires_at).toLocaleDateString("es-VE")}`
                        : "Permanente hasta revocar"}{" "}
                      • {link.download_count} descargas
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isActive && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(link.token)}
                          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                        >
                          {copiedToken === link.token ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar enlace</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await revokeAdminStShareLink(link.id);
                            await refreshContents(selectedEmpresaId, activeFolderId);
                          }}
                          className="h-8 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold cursor-pointer"
                        >
                          Revocar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setNewFolderOpen(false)}
        >
          <form
            onSubmit={handleCreateFolder}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Nueva Carpeta
              </h3>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre de la carpeta *
                </label>
                <input
                  type="text"
                  required
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Ej: OSI-2026-0142 - Iluminación"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  OSI (opcional)
                </label>
                <input
                  type="text"
                  value={newFolderOsi}
                  onChange={(e) => setNewFolderOsi(e.target.value)}
                  placeholder="Ej: OSI-2026-0142"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
                />
              </div>

              {!activeFolderId && reportes.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vincular a evaluación existente (opcional)
                  </label>
                  <select
                    value={newFolderReporteId}
                    onChange={(e) => setNewFolderReporteId(e.target.value)}
                    className="w-full h-10 px-3 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-orange-400"
                  >
                    <option value="">Carpeta independiente (no vinculada)</option>
                    {reportes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.osi ? `[${r.osi}] ` : ""}
                        {r.titulo}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="h-9 px-4 rounded-xl text-xs font-semibold bg-[#EA580C] hover:bg-orange-600 text-white disabled:opacity-50 cursor-pointer"
              >
                {creatingFolder ? "Creando..." : "Crear Carpeta"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Share Link Modal */}
      {shareTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShareTarget(null)}
        >
          <form
            onSubmit={handleCreateShareLink}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Compartir {shareTarget.type === "carpeta" ? "Carpeta" : "Archivo"}
              </h3>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Título visible en el enlace
                </label>
                <input
                  type="text"
                  value={shareTitle}
                  onChange={(e) => setShareTitle(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fecha de expiración (dejar vacío para permanente hasta revocar)
                </label>
                <input
                  type="datetime-local"
                  value={shareExpires}
                  onChange={(e) => setShareExpires(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Clave / PIN de acceso (opcional)
                </label>
                <input
                  type="text"
                  value={sharePassword}
                  onChange={(e) => setSharePassword(e.target.value)}
                  placeholder="Dejar vacío para acceso directo con el enlace"
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-orange-400"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingShare}
                className="h-9 px-4 rounded-xl text-xs font-semibold bg-[#EA580C] hover:bg-orange-600 text-white disabled:opacity-50 cursor-pointer"
              >
                {creatingShare ? "Generando..." : "Generar y Copiar Enlace"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
