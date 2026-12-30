"use client";

import Link from "next/link";
import {
  Sparkles,
  BookOpen,
  AlignLeft,
  ClipboardCheck,
  FilePlus2,
  ArrowRight,
  Clock,
  CheckCircle2,
  User,
} from "lucide-react";
import type { ContentWorkspacePulse } from "@/app/actions/role-workspace-pulse";

interface ContentPulseWidgetProps {
  pulse: ContentWorkspacePulse | null;
  loading?: boolean;
}

function formatDateCompact(dateStr: string | null): string {
  if (!dateStr) return "";
  try {
    const raw = dateStr.split("T")[0];
    const [y, m, d] = raw.split("-");
    const months = [
      "Ene", "Feb", "Mar", "Abr", "May", "Jun",
      "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
    ];
    return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1] || m} ${y}`;
  } catch {
    return dateStr;
  }
}

export function ContentPulseWidget({
  pulse,
  loading = false,
}: ContentPulseWidgetProps) {
  if (loading) {
    return (
      <div className="mb-8 rounded-2xl bg-white border border-slate-200 p-6 shadow-xs animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-slate-100" />
          ))}
        </div>
        <div className="h-24 rounded-xl bg-slate-100" />
      </div>
    );
  }

  const data = pulse ?? {
    solicitudesPendientes: 0,
    solicitudesEnProceso: 0,
    solicitudesActivasTotal: 0,
    activeRequests: [],
    totalCursos: 0,
    totalPlantillasCursos: 0,
    totalPlantillasExamenes: 0,
  };

  return (
    <div className="mb-8 rounded-2xl bg-white border border-emerald-200/80 shadow-xs overflow-hidden">
      <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500" />

      <div className="p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          {/* Left: Studio Metrics */}
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Estudio de Contenido
              </span>
              <span className="text-xs text-slate-500 font-medium">
                Resumen del catálogo y diseño instruccional
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {data.solicitudesActivasTotal > 0
                ? `Tienes ${data.solicitudesActivasTotal} ${
                    data.solicitudesActivasTotal === 1
                      ? "solicitud de diseño activa"
                      : "solicitudes de diseño activas"
                  }`
                : "Sin solicitudes de diseño pendientes por ahora"}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {data.solicitudesActivasTotal > 0
                ? "Revisa los requerimientos de nuevos cursos y presentaciones o actualiza el catálogo académico."
                : "Buen momento para enriquecer plantillas de cursos, presentaciones y bancos de evaluaciones."}
            </p>

            {/* 4 KPI Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
              <Link
                href="/dashboard/capacitacion/nuevos-servicios"
                className="rounded-xl p-3 bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200/80 transition-colors group"
              >
                <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-semibold mb-1">
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Diseño Activo</span>
                </div>
                <p className="text-2xl font-extrabold text-emerald-950">
                  {data.solicitudesActivasTotal}
                </p>
                <p className="text-[11px] text-emerald-700/80 mt-0.5">
                  {data.solicitudesPendientes} pend. · {data.solicitudesEnProceso} proc.
                </p>
              </Link>

              <Link
                href="/dashboard/capacitacion/gestion-cursos"
                className="rounded-xl p-3 bg-slate-50 hover:bg-teal-50/50 border border-slate-200/80 hover:border-teal-200 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-teal-700 text-xs font-semibold mb-1">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Cursos Activos</span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900">
                  {data.totalCursos}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">En catálogo</p>
              </Link>

              <Link
                href="/dashboard/capacitacion/gestion-plantillas-cursos"
                className="rounded-xl p-3 bg-slate-50 hover:bg-cyan-50/50 border border-slate-200/80 hover:border-cyan-200 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-cyan-700 text-xs font-semibold mb-1">
                  <AlignLeft className="w-3.5 h-3.5" />
                  <span>Plantillas</span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900">
                  {data.totalPlantillasCursos}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">De cursos</p>
              </Link>

              <Link
                href="/dashboard/capacitacion/gestion-examenes"
                className="rounded-xl p-3 bg-slate-50 hover:bg-indigo-50/50 border border-slate-200/80 hover:border-indigo-200 transition-colors"
              >
                <div className="flex items-center gap-1.5 text-indigo-700 text-xs font-semibold mb-1">
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Evaluaciones</span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900">
                  {data.totalPlantillasExamenes}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Bancos QR</p>
              </Link>
            </div>
          </div>

          {/* Right: Active Design Requests Mini-Queue */}
          <div className="lg:w-[390px] lg:border-l lg:border-slate-200/80 lg:pl-6 flex-shrink-0">
            <div className="flex items-center justify-between text-xs mb-3">
              <span className="font-bold uppercase tracking-wider text-slate-700">
                Solicitudes de Diseño Recientes
              </span>
              <Link
                href="/dashboard/capacitacion/nuevos-servicios"
                className="font-semibold text-emerald-600 hover:text-emerald-800"
              >
                Abrir módulo →
              </Link>
            </div>

            {data.activeRequests.length === 0 ? (
              <div className="rounded-xl bg-emerald-50/50 border border-emerald-200/70 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-emerald-900">
                    Bandeja de diseño al día
                  </p>
                  <p className="text-xs text-emerald-700/80 mt-0.5 leading-relaxed">
                    No hay solicitudes de nuevos cursos pendientes ni en proceso.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {data.activeRequests.map((req) => {
                  const isPending = req.estatusId === 35;
                  return (
                    <Link
                      key={req.id}
                      href="/dashboard/capacitacion/nuevos-servicios"
                      className="block rounded-xl bg-slate-50 hover:bg-emerald-50/50 border border-slate-200 hover:border-emerald-300 p-3 transition-all group"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isPending
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-sky-50 text-sky-800 border-sky-200"
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {req.estatusNombre}
                        </span>
                        {req.fechaSolicitud && (
                          <span className="text-[10px] text-slate-400 font-medium">
                            {formatDateCompact(req.fechaSolicitud)}
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-bold text-slate-900 truncate group-hover:text-emerald-900">
                        {req.nombreSugerido}
                      </p>

                      <div className="flex items-center justify-between mt-1.5 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 truncate">
                          <User className="w-3 h-3 text-slate-400" />
                          {req.solicitanteNombre || "Solicitante"}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-transform flex-shrink-0" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
