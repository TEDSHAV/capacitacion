"use client";

import {
  Award,
  IdCard,
  Users,
  CalendarClock,
  ShieldCheck,
  ArrowUpRight,
  CheckCircle2,
  BarChart3,
} from "lucide-react";
import type { ClienteMetrics, ClienteExpirationSummary } from "@/types";

interface ClienteMetricsCardsProps {
  metrics: ClienteMetrics;
  expirations: ClienteExpirationSummary;
  stReportsCount: number;
  activeTypeFilter: "all" | "certificates" | "carnets";
  activeCourseFilter?: number;
  onSelectTypeFilter?: (type: "all" | "carnets") => void;
  onSelectCourseFilter?: (courseId: number | undefined) => void;
  onOpenExpirations?: () => void;
  onOpenServiciosTecnicos?: () => void;
}

export function ClienteMetricsCards({
  metrics,
  expirations,
  stReportsCount,
  activeTypeFilter,
  activeCourseFilter,
  onSelectTypeFilter,
  onSelectCourseFilter,
  onOpenExpirations,
  onOpenServiciosTecnicos,
}: ClienteMetricsCardsProps) {
  const expiredTotal =
    expirations.expiredRecent.certs + expirations.expiredRecent.carnets;
  const urgentTotal =
    expirations.urgent30.certs + expirations.urgent30.carnets;
  const totalAttention =
    expirations.totalAttentionCerts + expirations.totalAttentionCarnets;

  const hasUrgentOrExpired = expiredTotal > 0 || urgentTotal > 0;
  const showStCard = stReportsCount > 0;
  const topCourses = metrics.certificatesByCourse.slice(0, 5);
  const maxCourseCount = topCourses[0]?.count || 1;

  return (
    <div className="space-y-4">
      {/* Bento KPI Row */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          showStCard ? "lg:grid-cols-5" : "lg:grid-cols-4"
        } gap-3.5`}
      >
        {/* Certificados */}
        <button
          type="button"
          onClick={() => onSelectTypeFilter?.("all")}
          className={`text-left bg-white rounded-2xl border p-5 transition-all cursor-pointer group ${
            activeTypeFilter === "all"
              ? "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-emerald-300"
              : "border-slate-200/70 opacity-85 hover:opacity-100 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Certificados
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {metrics.totalCertificates.toLocaleString("es-VE")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Documentos emitidos
          </p>
        </button>

        {/* Carnets PVC */}
        <button
          type="button"
          onClick={() =>
            onSelectTypeFilter?.(activeTypeFilter === "carnets" ? "all" : "carnets")
          }
          className={`text-left bg-white rounded-2xl border p-5 transition-all cursor-pointer group ${
            activeTypeFilter === "carnets"
              ? "border-sky-400 ring-2 ring-sky-500/15 shadow-sm"
              : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-sky-300"
          }`}
          title="Filtrar lotes con Carnets PVC"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Carnets PVC
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center">
              <IdCard className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {metrics.totalCarnets.toLocaleString("es-VE")}
          </p>
          <p className="text-xs text-slate-500 mt-1 flex items-center justify-between">
            <span>{activeTypeFilter === "carnets" ? "Filtro activo" : "Clic para filtrar"}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600 transition-colors" />
          </p>
        </button>

        {/* Participantes */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Personal Capacitado
            </span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200/70 text-slate-600 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <p className="text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {metrics.totalParticipants.toLocaleString("es-VE")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Participantes únicos
          </p>
        </div>

        {/* Próximos Vencimientos (Renewal Radar KPI) */}
        <button
          type="button"
          onClick={onOpenExpirations}
          className={`text-left rounded-2xl border p-5 transition-all cursor-pointer group ${
            hasUrgentOrExpired
              ? "bg-rose-50/40 border-rose-200/80 hover:border-rose-300"
              : totalAttention > 0
                ? "bg-amber-50/40 border-amber-200/80 hover:border-amber-300"
                : "bg-white border-slate-200/90 hover:border-emerald-300"
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Renovaciones
            </span>
            <div
              className={`w-8 h-8 rounded-xl border flex items-center justify-center ${
                hasUrgentOrExpired
                  ? "bg-rose-50 border-rose-200/80 text-rose-600"
                  : totalAttention > 0
                    ? "bg-amber-50 border-amber-200/80 text-amber-600"
                    : "bg-emerald-50 border-emerald-100 text-emerald-600"
              }`}
            >
              {totalAttention > 0 ? (
                <CalendarClock className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
            </div>
          </div>
          <p className="text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {totalAttention.toLocaleString("es-VE")}
          </p>
          <p className="text-xs text-slate-600 mt-1 flex items-center justify-between gap-1">
            <span className="truncate">
              {totalAttention === 0
                ? "Vigencias al día"
                : expiredTotal > 0
                  ? `${expiredTotal} venc. · ${totalAttention - expiredTotal} próx.`
                  : "Próximos 90 días"}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
          </p>
        </button>

        {/* Servicios Técnicos (only if applicable) */}
        {showStCard && (
          <button
            type="button"
            onClick={onOpenServiciosTecnicos}
            className="text-left bg-white rounded-2xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-orange-300 p-5 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Serv. Técnicos
              </span>
              <div className="w-8 h-8 rounded-xl bg-orange-50 border border-orange-100 text-[#EA580C] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>
            <p className="text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {stReportsCount.toLocaleString("es-VE")}
            </p>
            <p className="text-xs text-slate-500 mt-1 flex items-center justify-between">
              <span>Carpetas disponibles</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#EA580C] transition-colors" />
            </p>
          </button>
        )}
      </div>

      {/* Interactive Course Breakdown Strip (only if there are >= 2 distinct courses) */}
      {topCourses.length > 1 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] px-5 py-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Principales Capacitaciones
              </h3>
            </div>
            {activeCourseFilter && onSelectCourseFilter && (
              <button
                type="button"
                onClick={() => onSelectCourseFilter(undefined)}
                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
              >
                Ver todos los cursos
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            {topCourses.map((course) => {
              const pct = Math.max(8, Math.round((course.count / maxCourseCount) * 100));
              const isSelected = activeCourseFilter === course.courseId;
              return (
                <button
                  key={course.courseId}
                  type="button"
                  onClick={() =>
                    onSelectCourseFilter?.(isSelected ? undefined : course.courseId)
                  }
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? "bg-emerald-50/70 border-emerald-300"
                      : "bg-slate-50/60 border-slate-200/60 hover:bg-white hover:border-slate-300"
                  }`}
                  title={`Filtrar por ${course.courseName}`}
                >
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-slate-800 line-clamp-1">
                      {course.courseName}
                    </span>
                    <span className="text-xs font-semibold font-mono tabular-nums text-slate-600 shrink-0">
                      {course.count}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200/70 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isSelected ? "bg-emerald-600" : "bg-emerald-500/80"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
