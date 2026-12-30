"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  Building2,
  User,
  MapPin,
  Clock,
  ExternalLink,
  ArrowRight,
  CalendarDays,
} from "lucide-react";
import type { UpcomingCourseItem } from "@/app/actions/role-workspace-pulse";
import { OsiPreviewModal } from "@/components/osi/OsiPreviewModal";

interface UpcomingCoursesWidgetProps {
  items: UpcomingCourseItem[];
  total: number;
  loading?: boolean;
  /** Visual density: default full card for Certificados workspace */
  compact?: boolean;
}

function formatShortDate(dateStr: string): { weekday: string; day: string; month: string } {
  try {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const weekday = new Intl.DateTimeFormat("es-VE", {
      weekday: "short",
      timeZone: "UTC",
    })
      .format(dt)
      .replace(".", "");
    const month = new Intl.DateTimeFormat("es-VE", {
      month: "short",
      timeZone: "UTC",
    })
      .format(dt)
      .replace(".", "");
    return {
      weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
      day: String(d),
      month: month.charAt(0).toUpperCase() + month.slice(1),
    };
  } catch {
    return { weekday: "", day: dateStr, month: "" };
  }
}

function formatTime12h(timeStr: string | null): string | null {
  if (!timeStr) return null;
  const match = timeStr.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return timeStr;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
}

export function UpcomingCoursesWidget({
  items,
  total,
  loading = false,
  compact = false,
}: UpcomingCoursesWidgetProps) {
  const [previewOsi, setPreviewOsi] = useState<{ id: number; nro: string } | null>(
    null,
  );

  if (loading) {
    return (
      <div className="mb-8 rounded-2xl bg-white border border-slate-200 p-6 shadow-xs animate-pulse">
        <div className="flex items-center justify-between mb-4">
          <div className="h-5 w-56 rounded bg-slate-200" />
          <div className="h-4 w-28 rounded bg-slate-100" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  const visibleItems = compact ? items.slice(0, 4) : items.slice(0, 6);

  return (
    <>
      <div className="mb-8 rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500" />

        <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center flex-shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Próximos Cursos Programados
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200">
                  Próximos 7 días · {total}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Anticípate a la carga entrante de certificados y valida plantillas o datos de la OSI con tiempo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/capacitacion/seguimiento-servicios"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors shadow-2xs"
            >
              <span>Ver agenda completa</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <div className="p-5">
          {visibleItems.length === 0 ? (
            <div className="flex items-center justify-between gap-4 py-3 px-4 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="w-4 h-4 text-slate-400" />
                <span>
                  No hay sesiones pautadas en los próximos 7 días.
                </span>
              </div>
              <Link
                href="/dashboard/capacitacion/gestion-osi"
                className="font-semibold text-blue-600 hover:text-blue-800"
              >
                Consultar OSIs →
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visibleItems.map((item) => {
                const { weekday, day, month } = formatShortDate(item.fecha);
                const timeStr = formatTime12h(item.horaInicio);
                const isTomorrow = item.daysFromToday === 1;

                return (
                  <div
                    key={`${item.osiId}:${item.nroSesion}`}
                    className="group rounded-xl border border-slate-200/90 hover:border-sky-300 bg-white hover:bg-sky-50/20 p-3.5 transition-all flex gap-3 shadow-2xs hover:shadow-sm"
                  >
                    {/* Calendar Tile */}
                    <div
                      className={`w-13 flex-shrink-0 rounded-xl border flex flex-col items-center justify-center py-2 px-1 text-center ${
                        isTomorrow
                          ? "bg-amber-50 border-amber-200 text-amber-900"
                          : "bg-slate-50 border-slate-200 text-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                        {weekday}
                      </span>
                      <span className="text-xl font-extrabold leading-none my-0.5">
                        {day}
                      </span>
                      <span className="text-[10px] font-semibold uppercase opacity-75">
                        {month}
                      </span>
                    </div>

                    {/* Details */}
                    <div className="min-w-0 flex-1 flex flex-col">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewOsi({ id: item.osiId, nro: item.nroOsi })
                          }
                          className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Ver ficha técnica de la OSI"
                        >
                          <span>OSI {item.nroOsi}</span>
                          <ExternalLink className="w-2.5 h-2.5 text-sky-500" />
                        </button>

                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isTomorrow
                              ? "bg-amber-100 text-amber-800 border border-amber-200"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {isTomorrow
                            ? "Mañana"
                            : `En ${item.daysFromToday} días`}
                        </span>

                        {item.totalSesiones > 1 && (
                          <span className="text-[10px] font-medium text-slate-500">
                            S{item.nroSesion}/{item.totalSesiones}
                          </span>
                        )}
                      </div>

                      <h3
                        className="text-xs font-bold text-slate-900 line-clamp-1 mb-1"
                        title={item.servicio}
                      >
                        {item.servicio}
                      </h3>

                      <div className="space-y-0.5 text-[11px] text-slate-500 mt-auto">
                        <div className="flex items-center gap-1.5 truncate">
                          <Building2 className="w-3 h-3 text-slate-400 flex-shrink-0" />
                          <span className="truncate font-medium text-slate-700">
                            {item.nombreEmpresa}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="inline-flex items-center gap-1 truncate max-w-[150px]">
                            <User className="w-3 h-3 text-slate-400 flex-shrink-0" />
                            <span className="truncate">
                              {item.facilitadorNombre || "Por asignar"}
                            </span>
                          </span>

                          {timeStr && (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {timeStr}
                            </span>
                          )}

                          {item.ciudad && (
                            <span className="inline-flex items-center gap-1 truncate text-slate-400">
                              <MapPin className="w-3 h-3 flex-shrink-0" />
                              <span className="truncate">{item.ciudad}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {total > visibleItems.length && (
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                Mostrando {visibleItems.length} de {total} sesiones programadas para los próximos 7 días.
              </span>
              <Link
                href="/dashboard/capacitacion/seguimiento-servicios"
                className="font-semibold text-sky-600 hover:text-sky-800"
              >
                Ver todas en Seguimiento →
              </Link>
            </div>
          )}
        </div>
      </div>

      {previewOsi && (
        <OsiPreviewModal
          osiId={previewOsi.id}
          osiNumber={previewOsi.nro}
          isOpen={true}
          onClose={() => setPreviewOsi(null)}
        />
      )}
    </>
  );
}
