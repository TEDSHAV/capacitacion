"use client";

import { useState } from "react";
import {
  Calendar,
  Users,
  MapPin,
  Lock,
  ChevronDown,
  Clock,
} from "lucide-react";
import type { HiddenBatchSummary } from "@/types";

interface ClientePendingBatchesProps {
  batches: HiddenBatchSummary[];
}

export function ClientePendingBatches({ batches }: ClientePendingBatchesProps) {
  // Keep compact/collapsed when there are many pending batches so bottom stays clean
  const [isOpen, setIsOpen] = useState(batches.length <= 3);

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

  if (!batches || batches.length === 0) return null;

  return (
    <section
      id="servicios-pendientes"
      className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer text-left"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Servicios pendientes de autorización
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold font-mono bg-amber-50 text-amber-700 border border-amber-200/70">
                {batches.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Estos lotes estarán habilitados para descarga una vez completada la autorización administrativa.
            </p>
          </div>
        </div>

        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div className="border-t border-slate-100 divide-y divide-slate-100">
          {batches.map((batch) => {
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
                className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/30"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md border border-slate-200/70">
                      OSI #{batch.nro_osi}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200/70">
                      <Lock className="w-3 h-3" />
                      Pendiente de autorización
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-800">
                    {batch.course_name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {formatDate(batch.fecha_emision)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {batch.participant_count}{" "}
                      {batch.participant_count === 1 ? "participante" : "participantes"}
                    </span>
                    {locationText && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {locationText}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-500 shrink-0 self-start sm:self-center"
                  title="Documentos pendientes de autorización"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-500" />
                  <span>Bloqueado</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
