"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Download,
  Printer,
  Maximize2,
  Minimize2,
  ExternalLink,
  FileText,
  Award,
  ClipboardList,
  Archive,
  AlertCircle,
  IdCard,
} from "lucide-react";

export interface ClientePdfModalDoc {
  id: string;
  label: string;
  url: string;
  downloadUrl?: string;
  icon?: "certificate" | "carnet" | "file" | "clipboard";
  badge?: string;
}

export interface ClientePdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  documents: ClientePdfModalDoc[];
  initialDocId?: string;
  zipDownloadUrl?: string;
  zipDownloadLabel?: string;
}

export function ClientePdfModal({
  isOpen,
  onClose,
  title,
  subtitle,
  documents,
  initialDocId,
  zipDownloadUrl,
  zipDownloadLabel = "Descargar Lote (ZIP)",
}: ClientePdfModalProps) {
  const [userSelectedDocId, setUserSelectedDocId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedFrameKey, setLoadedFrameKey] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  const activeDocId =
    userSelectedDocId && documents.some((d) => d.id === userSelectedDocId)
      ? userSelectedDocId
      : initialDocId && documents.some((d) => d.id === initialDocId)
        ? initialDocId
        : documents[0]?.id ?? "";

  const activeDoc = documents.find((d) => d.id === activeDocId) || documents[0];
  const frameKey = activeDoc ? `${activeDoc.id}-${activeDoc.url}` : "";
  const isFrameLoading = loadedFrameKey !== frameKey && !loadError;

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !activeDoc) return null;

  const currentViewUrl = activeDoc.url;
  const currentDownloadUrl = activeDoc.downloadUrl || activeDoc.url;

  const handlePrint = () => {
    try {
      if (iframeRef.current && iframeRef.current.contentWindow) {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
      } else {
        window.open(currentViewUrl, "_blank");
      }
    } catch {
      window.open(currentViewUrl, "_blank");
    }
  };

  const renderDocIcon = (icon?: string) => {
    switch (icon) {
      case "certificate":
        return <Award className="w-4 h-4" />;
      case "carnet":
        return <IdCard className="w-4 h-4" />;
      case "clipboard":
        return <ClipboardList className="w-4 h-4" />;
      default:
        return <FileText className="w-4 h-4" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 bg-slate-900/25 backdrop-blur-[2px] transition-all duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white border border-slate-200/90 shadow-2xl shadow-slate-900/10 flex flex-col overflow-hidden transition-all duration-200 ${
          isFullscreen
            ? "fixed inset-0 w-full h-full rounded-none"
            : "w-full max-w-6xl h-[92vh] rounded-2xl"
        }`}
      >
        {/* Top Header */}
        <div className="bg-white border-b border-slate-200/80 px-4 py-3 sm:px-6 sm:py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/70 flex items-center justify-center shrink-0">
              {renderDocIcon(activeDoc.icon)}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-slate-900 truncate tracking-tight">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {/* Multi-doc Switcher */}
          {documents.length > 1 && (
            <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70 order-3 sm:order-2 w-full sm:w-auto overflow-x-auto">
              {documents.map((doc) => {
                const isSelected = doc.id === activeDocId;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      if (doc.id !== activeDocId) {
                        setUserSelectedDocId(doc.id);
                        setLoadError(null);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition-all cursor-pointer ${
                      isSelected
                        ? "bg-white text-emerald-700 font-semibold shadow-xs border border-slate-200/70"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {renderDocIcon(doc.icon)}
                    <span>{doc.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 order-2 sm:order-3 ml-auto sm:ml-0 shrink-0">
            <a
              href={currentDownloadUrl}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
              title="Descargar documento PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Descargar PDF</span>
            </a>

            {zipDownloadUrl && (
              <a
                href={zipDownloadUrl}
                download
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
                title={zipDownloadLabel}
              >
                <Archive className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden lg:inline">{zipDownloadLabel}</span>
              </a>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Imprimir"
            >
              <Printer className="w-4 h-4" />
            </button>

            <a
              href={currentViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
              title="Abrir en nueva pestaña"
            >
              <ExternalLink className="w-4 h-4" />
            </a>

            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors hidden sm:inline-flex cursor-pointer"
              title={isFullscreen ? "Restaurar tamaño" : "Pantalla completa"}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors ml-0.5 cursor-pointer"
              title="Cerrar (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="relative flex-1 bg-slate-100/80 flex flex-col items-center justify-center overflow-hidden">
          {isFrameLoading && (
            <div className="absolute inset-0 z-10 bg-white/85 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
              <div className="relative">
                <div className="w-10 h-10 rounded-full border-2 border-emerald-200 border-t-emerald-600 animate-spin" />
                <FileText className="w-4 h-4 text-emerald-600 absolute inset-0 m-auto" />
              </div>
              <p className="text-slate-600 text-sm font-medium mt-3">
                Cargando vista previa...
              </p>
            </div>
          )}

          {loadError ? (
            <div className="p-8 text-center max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm mx-4">
              <AlertCircle className="w-11 h-11 text-amber-500 mx-auto mb-3" />
              <h4 className="text-slate-900 font-semibold text-base mb-1">
                No se pudo cargar la vista previa directa
              </h4>
              <p className="text-slate-500 text-xs mb-5">{loadError}</p>
              <div className="flex items-center justify-center gap-2.5">
                <a
                  href={currentViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition-colors"
                >
                  Abrir en nueva pestaña
                </a>
                <a
                  href={currentDownloadUrl}
                  download
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-colors"
                >
                  Descargar archivo
                </a>
              </div>
            </div>
          ) : (
            <iframe
              key={frameKey}
              ref={iframeRef}
              src={`${currentViewUrl}#view=FitH&toolbar=1`}
              title={activeDoc.label}
              className="w-full h-full border-0 bg-slate-100"
              onLoad={() => setLoadedFrameKey(frameKey)}
              onError={() => {
                setLoadError(
                  "El navegador bloqueó la vista previa incrustada. Puedes abrir o descargar el PDF directamente.",
                );
              }}
            />
          )}

          {/* Mobile helper */}
          <div className="w-full bg-white border-t border-slate-200 px-4 py-2 flex items-center justify-between text-[11px] text-slate-500 sm:hidden shrink-0">
            <span className="truncate">¿Problemas para visualizar en móvil?</span>
            <a
              href={currentViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-600 hover:underline font-semibold shrink-0 ml-2"
            >
              Abrir PDF
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
