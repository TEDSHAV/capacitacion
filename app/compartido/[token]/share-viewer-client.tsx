"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ChevronRight,
  Clock,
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
  Lock,
  Presentation,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  formatFileSize,
  getFileCategory,
  isInlinePreviewable,
  type StFileCategory,
} from "@/lib/st-documentos-utils";

interface ShareFolder {
  id: string;
  nombre: string;
  osi?: string | null;
}

interface ShareFile {
  id: string;
  nombre: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface SharePayload {
  status: "ok" | "password_required" | "expired" | "revoked" | "not_found";
  type?: "carpeta" | "archivo";
  titulo?: string;
  empresaNombre?: string | null;
  expiresAt?: string | null;
  rootFolderId?: string;
  activeFolderId?: string;
  breadcrumbs?: { id: string; nombre: string }[];
  subfolders?: ShareFolder[];
  files?: ShareFile[];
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

export function ShareViewerClient({ token }: { token: string }) {
  const [data, setData] = useState<SharePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [preview, setPreview] = useState<{
    type: "pdf" | "image";
    name: string;
    url: string;
    downloadUrl: string;
  } | null>(null);

  const fetchShare = useCallback(
    async (targetFolderId: string | null) => {
      setLoading(true);
      try {
        const qs = targetFolderId
          ? `?folderId=${encodeURIComponent(targetFolderId)}`
          : "";
        const res = await fetch(`/api/compartido/${encodeURIComponent(token)}${qs}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as SharePayload;
        setData(json);
      } catch {
        setData({ status: "not_found" });
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void fetchShare(folderId);
  }, [fetchShare, folderId]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    setPasswordError(null);
    try {
      const res = await fetch(`/api/compartido/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setPasswordError(err.error || "Clave incorrecta");
      } else {
        setPassword("");
        await fetchShare(null);
      }
    } catch {
      setPasswordError("Error verificando clave");
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Branded Top Bar */}
      <header className="bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-200/70 text-[#EA580C] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">
                SHA de Venezuela, C.A.
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Documentos de Servicios Técnicos
              </p>
            </div>
          </div>

          {data?.expiresAt && (
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 bg-slate-100 px-3 py-1.5 rounded-full shrink-0">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Válido hasta{" "}
                {new Date(data.expiresAt).toLocaleDateString("es-VE", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </span>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-7 h-7 animate-spin text-[#EA580C]" />
            <p className="text-sm font-medium">Cargando documentos compartidos...</p>
          </div>
        ) : !data ||
          data.status === "not_found" ||
          data.status === "expired" ||
          data.status === "revoked" ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 py-16 px-6 max-w-lg mx-auto text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              {data?.status === "expired"
                ? "Este enlace ha expirado"
                : data?.status === "revoked"
                  ? "Este enlace fue revocado"
                  : "Enlace no encontrado"}
            </h1>
            <p className="text-sm text-slate-500">
              Si necesita acceso a estos documentos, solicite un nuevo enlace o
              ingrese a través del Portal de Clientes.
            </p>
          </div>
        ) : data.status === "password_required" ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 max-w-md mx-auto space-y-5 shadow-xs">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-200/70 text-[#EA580C] flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-semibold text-slate-900">
                {data.titulo || "Documentos Protegidos"}
              </h1>
              {data.empresaNombre && (
                <p className="text-xs text-slate-500">{data.empresaNombre}</p>
              )}
              <p className="text-xs text-slate-500">
                Ingrese la clave de acceso para ver y descargar los archivos.
              </p>
            </div>

            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Clave de acceso"
                autoFocus
                className="w-full h-11 px-4 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-500/10"
              />
              {passwordError && (
                <p className="text-xs text-rose-600 font-medium">{passwordError}</p>
              )}
              <button
                type="submit"
                disabled={unlocking || !password.trim()}
                className="w-full h-11 rounded-xl bg-[#EA580C] hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {unlocking ? "Verificando..." : "Acceder"}
              </button>
            </form>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                {data.empresaNombre && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#EA580C]">
                    {data.empresaNombre}
                  </p>
                )}
                <h1 className="text-xl font-semibold text-slate-900 truncate mt-0.5">
                  {data.titulo}
                </h1>
                {data.breadcrumbs && data.breadcrumbs.length > 0 && (
                  <nav className="flex flex-wrap items-center gap-1 mt-2 text-xs">
                    {data.breadcrumbs.map((b, idx) => {
                      const isLast = idx === data.breadcrumbs!.length - 1;
                      return (
                        <div key={b.id} className="inline-flex items-center gap-1">
                          {idx > 0 && (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                          )}
                          <button
                            type="button"
                            onClick={() => setFolderId(b.id)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                              isLast
                                ? "bg-orange-50 text-[#EA580C] font-semibold"
                                : "text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            {idx === 0 && <Home className="w-3.5 h-3.5" />}
                            <span>{b.nombre}</span>
                          </button>
                        </div>
                      );
                    })}
                  </nav>
                )}
              </div>

              {data.type === "carpeta" && data.activeFolderId && (
                <a
                  href={`/api/compartido/${encodeURIComponent(token)}/download?zip=true&folderId=${encodeURIComponent(data.activeFolderId)}`}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-semibold bg-[#EA580C] hover:bg-orange-600 text-white transition-colors shrink-0"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Descargar todo (ZIP)</span>
                </a>
              )}
            </div>

            {/* Contents */}
            <div className="p-6 space-y-5">
              {data.subfolders && data.subfolders.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Carpetas ({data.subfolders.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {data.subfolders.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setFolderId(sub.id)}
                        className="text-left group rounded-xl border border-slate-200/80 hover:border-orange-300 bg-white hover:bg-orange-50/20 p-3.5 transition-all flex items-center gap-3 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                          <Folder className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate group-hover:text-[#EA580C]">
                            {sub.nombre}
                          </p>
                          {sub.osi && (
                            <p className="text-[11px] font-mono text-slate-500">
                              {sub.osi}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {data.files && data.files.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Archivos ({data.files.length})
                  </p>
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                    {data.files.map((file) => {
                      const cat = getFileCategory(file.mime_type, file.nombre);
                      const canPreview = isInlinePreviewable(
                        file.mime_type,
                        file.nombre,
                      );
                      const viewUrl = `/api/compartido/${encodeURIComponent(token)}/download?archivoId=${encodeURIComponent(file.id)}`;
                      const dlUrl = `${viewUrl}&download=true`;

                      return (
                        <div
                          key={file.id}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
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

                          <div className="flex items-center gap-2 shrink-0">
                            {canPreview && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreview({
                                    type: cat === "pdf" ? "pdf" : "image",
                                    name: file.nombre,
                                    url: viewUrl,
                                    downloadUrl: dlUrl,
                                  })
                                }
                                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-orange-200/70 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Ver</span>
                              </button>
                            )}
                            <a
                              href={dlUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200"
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

              {(!data.subfolders || data.subfolders.length === 0) &&
                (!data.files || data.files.length === 0) && (
                  <div className="py-12 text-center text-slate-500">
                    <FolderOpen className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm">Esta carpeta está vacía.</p>
                  </div>
                )}
            </div>
          </div>
        )}
      </main>

      {/* Preview Modal */}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setPreview(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-5xl w-full h-[88vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {preview.name}
              </p>
              <div className="flex items-center gap-2">
                <a
                  href={preview.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950/95 overflow-auto flex items-center justify-center">
              {preview.type === "pdf" ? (
                <iframe
                  src={preview.url}
                  title={preview.name}
                  className="w-full h-full bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview.url}
                  alt={preview.name}
                  className="max-w-full max-h-full object-contain p-4"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
