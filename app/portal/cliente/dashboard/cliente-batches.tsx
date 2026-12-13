"use client";

import {
  Calendar,
  Users,
  ChevronDown,
  FileStack,
  Download,
  Loader2,
  Eye,
  Award,
  MapPin,
  FileText,
  IdCard,
  ExternalLink,
} from "lucide-react";
import { useState } from "react";
import type { ClienteBatchSummary, ClienteCertificateRow } from "@/types";
import { toTitleCase } from "@/utils/string-utils";
import { ClientePdfModal, type ClientePdfModalDoc } from "./cliente-pdf-modal";

interface ClienteBatchesProps {
  batches: ClienteBatchSummary[];
  expandedOsi?: number | null;
  onToggleExpand?: (nroOsi: number) => void;
  expandedCertificates?: ClienteCertificateRow[];
  expandedLoading?: boolean;
  title?: string;
}

function formatCedula(cedula: string | null | undefined, nacionalidad?: string): string {
  const raw = (cedula || "").trim();
  const hasE = /^[eE][\s\-:]*/.test(raw);
  const clean = raw.replace(/^[veVE][\s\-:]*/i, "").trim();
  const prefix = hasE || nacionalidad === "extranjero" ? "E-" : "V-";
  return `${prefix}${clean || raw}`;
}

export function ClienteBatches({
  batches,
  expandedOsi,
  onToggleExpand,
  expandedCertificates,
  expandedLoading,
  title = "Lotes de Capacitación Emitidos",
}: ClienteBatchesProps) {
  const [downloadingOsi, setDownloadingOsi] = useState<number | null>(null);
  const [activePdfModal, setActivePdfModal] = useState<{
    title: string;
    subtitle?: string;
    documents: ClientePdfModalDoc[];
    initialDocId?: string;
    zipDownloadUrl?: string;
    zipDownloadLabel?: string;
  } | null>(null);

  const handleOpenBatchDocuments = (e: React.MouseEvent, batch: ClienteBatchSummary) => {
    e.stopPropagation();
    setActivePdfModal({
      title: `Documentación OSI #${batch.nro_osi}`,
      subtitle: batch.course_name,
      documents: [
        {
          id: "certificacion_competencias",
          label: "Certificación de Competencias",
          url: `/api/batch-download-documents/${batch.nro_osi}?doc=certificacion_competencias`,
          downloadUrl: `/api/batch-download-documents/${batch.nro_osi}?doc=certificacion_competencias&download=true`,
          icon: "certificate",
        },
        {
          id: "nota_entrega",
          label: "Nota de Entrega",
          url: `/api/batch-download-documents/${batch.nro_osi}?doc=nota_entrega`,
          downloadUrl: `/api/batch-download-documents/${batch.nro_osi}?doc=nota_entrega&download=true`,
          icon: "clipboard",
        },
      ],
      initialDocId: "certificacion_competencias",
      zipDownloadUrl: `/api/batch-download-documents/${batch.nro_osi}`,
      zipDownloadLabel: "Descargar Documentos (ZIP)",
    });
  };

  const handleOpenCertificatePdf = (
    cert: ClienteCertificateRow,
    initialTab: "certificate" | "carnet" = "certificate",
  ) => {
    const certIdentifier = cert.uuid || cert.id;
    const docs: ClientePdfModalDoc[] = [
      {
        id: "certificate",
        label: "Certificado",
        url: `/api/generate-certificate-pdf/${certIdentifier}`,
        downloadUrl: `/api/generate-certificate-pdf/${certIdentifier}`,
        icon: "certificate",
      },
    ];

    if (cert.carnet_id) {
      docs.push({
        id: "carnet",
        label: "Carnet PVC",
        url: `/api/generate-carnet-pdf/${cert.carnet_id}`,
        downloadUrl: `/api/generate-carnet-pdf/${cert.carnet_id}`,
        icon: "carnet",
      });
    }

    setActivePdfModal({
      title: toTitleCase(cert.participant_nombre),
      subtitle: `${cert.course_nombre || "Capacitación"} • ${formatCedula(
        cert.participant_cedula,
        cert.participant_nacionalidad,
      )}`,
      documents: docs,
      initialDocId: initialTab === "carnet" && cert.carnet_id ? "carnet" : "certificate",
    });
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return "N/A";
    const date = dateString.includes("T")
      ? new Date(dateString)
      : new Date(dateString + "T12:00:00");
    return date.toLocaleDateString("es-VE", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  if (batches.length === 0) return null;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
          <FileStack className="w-4 h-4 text-emerald-600" />
          <span>{title}</span>
        </h2>
      </div>

      <div className="grid gap-3">
        {batches.map((batch) => {
          const isExpanded = expandedOsi === batch.nro_osi;
          const locationText =
            batch.sede_names.length > 0
              ? batch.sede_names.length === 1
                ? `${batch.city_names[0] ? `${batch.city_names[0]} — ` : ""}${batch.sede_names[0]}`
                : "Múltiples sedes"
              : batch.city_names.length === 1
                ? batch.city_names[0]
                : batch.city_names.length > 1
                  ? "Múltiples ubicaciones"
                  : null;

          return (
            <div
              key={batch.nro_osi}
              className={`bg-white rounded-2xl border transition-all overflow-hidden ${
                isExpanded
                  ? "border-emerald-300 shadow-[0_6px_24px_rgba(15,23,42,0.05)]"
                  : "border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300"
              }`}
            >
              {/* Batch Summary Header */}
              <div
                onClick={() => onToggleExpand?.(batch.nro_osi)}
                className="p-5 sm:px-6 cursor-pointer group"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2.5 min-w-0 flex-1">
                    {/* Top Chips */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-[11px] font-semibold font-mono bg-slate-100 text-slate-700 border border-slate-200/70">
                        OSI #{batch.nro_osi}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                        <Award className="w-3 h-3" />
                        Certificados
                      </span>
                      {(batch.carnet_count || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-sky-50 text-sky-700 border border-sky-200/60 font-mono tabular-nums">
                          <IdCard className="w-3 h-3" />
                          {batch.carnet_count}{" "}
                          {batch.carnet_count === 1 ? "Carnet" : "Carnets"}
                        </span>
                      )}
                    </div>

                    {/* Course Name */}
                    <h3 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight group-hover:text-emerald-700 transition-colors">
                      {batch.course_name}
                    </h3>

                    {/* Metadata Strip */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {formatDate(batch.fecha_emision)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {batch.participant_count}{" "}
                        {batch.participant_count === 1
                          ? "participante"
                          : "participantes"}
                      </span>
                      {locationText && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {locationText}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Clean Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => handleOpenBatchDocuments(e, batch)}
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/70 transition-colors flex-1 sm:flex-initial cursor-pointer"
                      title="Ver Certificación de Competencias y Nota de Entrega"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Soportes</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDownloadingOsi(batch.nro_osi);
                        window.open(`/api/batch-download-osi/${batch.nro_osi}`, "_blank");
                        setTimeout(() => setDownloadingOsi(null), 2500);
                      }}
                      className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors flex-1 sm:flex-initial cursor-pointer"
                      title="Descargar todos los certificados y carnets del lote (ZIP)"
                    >
                      {downloadingOsi === batch.nro_osi ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span>Descargar ZIP</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleExpand?.(batch.nro_osi);
                      }}
                      className={`h-9 inline-flex items-center justify-center gap-1 px-2.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                        isExpanded
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100"
                      }`}
                      aria-expanded={isExpanded}
                      title={isExpanded ? "Ocultar participantes" : "Ver participantes"}
                    >
                      <span className="hidden sm:inline">
                        {isExpanded ? "Ocultar" : "Participantes"}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Expanded Participants Drawer */}
              {isExpanded && (
                <div className="border-t border-slate-100 bg-slate-50/40">
                  {expandedLoading ? (
                    <div className="flex flex-col items-center py-10">
                      <Loader2 className="w-5 h-5 text-emerald-600 animate-spin" />
                      <p className="text-xs text-slate-500 mt-2">
                        Cargando participantes del lote...
                      </p>
                    </div>
                  ) : expandedCertificates && expandedCertificates.length > 0 ? (
                    <>
                      {/* Desktop Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200/70 text-slate-500 text-[11px] uppercase tracking-wider">
                              <th className="px-6 py-3 text-left font-semibold">
                                Participante
                              </th>
                              <th className="px-4 py-3 text-left font-semibold">
                                Cédula
                              </th>
                              <th className="px-4 py-3 text-left font-semibold">
                                Emisión
                              </th>
                              <th className="px-4 py-3 text-left font-semibold">
                                Ciudad
                              </th>
                              <th className="px-6 py-3 text-right font-semibold">
                                Documentos
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {expandedCertificates.map((cert) => {
                              const certIdentifier = cert.uuid || cert.id;
                              return (
                                <tr
                                  key={cert.id}
                                  className="hover:bg-slate-50/70 transition-colors"
                                >
                                  <td className="px-6 py-3.5 font-medium text-slate-900">
                                    {toTitleCase(cert.participant_nombre)}
                                  </td>
                                  <td className="px-4 py-3.5 text-slate-600 font-mono text-xs tabular-nums">
                                    {formatCedula(
                                      cert.participant_cedula,
                                      cert.participant_nacionalidad,
                                    )}
                                  </td>
                                  <td className="px-4 py-3.5 text-slate-600 text-xs">
                                    {formatDate(cert.fecha_emision)}
                                  </td>
                                  <td className="px-4 py-3.5 text-slate-500 text-xs">
                                    {cert.city_nombre_ciudad || "—"}
                                  </td>
                                  <td className="px-6 py-3.5">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleOpenCertificatePdf(cert, "certificate")
                                        }
                                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200/60 transition-colors cursor-pointer"
                                        title="Ver Certificado PDF"
                                      >
                                        <Award className="w-3.5 h-3.5" />
                                        <span>Certificado</span>
                                      </button>

                                      {cert.carnet_id && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenCertificatePdf(cert, "carnet")
                                          }
                                          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold text-sky-700 bg-sky-50/80 hover:bg-sky-100 border border-sky-200/60 transition-colors cursor-pointer"
                                          title="Ver Carnet PVC"
                                        >
                                          <IdCard className="w-3.5 h-3.5" />
                                          <span>Carnet</span>
                                        </button>
                                      )}

                                      <a
                                        href={`/api/generate-certificate-pdf/${certIdentifier}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors"
                                        title="Descargar Certificado PDF"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </a>

                                      <a
                                        href={`/verify-certificate/${certIdentifier}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors"
                                        title="Abrir página de verificación QR"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </a>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Card List */}
                      <div className="md:hidden divide-y divide-slate-100 bg-white">
                        {expandedCertificates.map((cert) => {
                          const certIdentifier = cert.uuid || cert.id;
                          return (
                            <div key={cert.id} className="p-4 space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">
                                    {toTitleCase(cert.participant_nombre)}
                                  </p>
                                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                                    {formatCedula(
                                      cert.participant_cedula,
                                      cert.participant_nacionalidad,
                                    )}
                                    {cert.city_nombre_ciudad
                                      ? ` · ${cert.city_nombre_ciudad}`
                                      : ""}
                                  </p>
                                </div>
                                <span className="text-[11px] text-slate-400 shrink-0">
                                  {formatDate(cert.fecha_emision)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenCertificatePdf(cert, "certificate")
                                  }
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70"
                                >
                                  <Award className="w-3.5 h-3.5" />
                                  Certificado
                                </button>
                                {cert.carnet_id && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenCertificatePdf(cert, "carnet")
                                    }
                                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200/70"
                                  >
                                    <IdCard className="w-3.5 h-3.5" />
                                    Carnet PVC
                                  </button>
                                )}
                                <a
                                  href={`/verify-certificate/${certIdentifier}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Verificar
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col items-center py-10 px-4 text-center">
                      <Award className="w-7 h-7 text-slate-300 mb-2" />
                      <p className="text-xs text-slate-500">
                        No se encontraron participantes con los filtros aplicados.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {activePdfModal && (
        <ClientePdfModal
          isOpen={!!activePdfModal}
          onClose={() => setActivePdfModal(null)}
          title={activePdfModal.title}
          subtitle={activePdfModal.subtitle}
          documents={activePdfModal.documents}
          initialDocId={activePdfModal.initialDocId}
          zipDownloadUrl={activePdfModal.zipDownloadUrl}
          zipDownloadLabel={activePdfModal.zipDownloadLabel}
        />
      )}
    </div>
  );
}
