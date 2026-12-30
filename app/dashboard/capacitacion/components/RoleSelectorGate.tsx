"use client";

import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertCircle,
  Sparkles,
  LayoutGrid,
  CalendarDays,
  FilePlus2,
  X,
} from "lucide-react";
import {
  CAPACITACION_ROLES,
  PRIMARY_ROLE_IDS,
  type CapacitacionRoleId,
  type ConcreteRoleId,
} from "@/lib/navigation/capacitacion-roles";
import type { RoleWorkspacePulseData } from "@/app/actions/role-workspace-pulse";
import type { AlertasCertificadosResumen } from "@/app/actions/alertas-certificados";
import type { ResumenOsisHoy } from "@/app/actions/alertas-servicios-hoy";
import { toTitleCase } from "@/utils/string-utils";

interface RoleSelectorGateProps {
  userName?: string | null;
  activeRole: CapacitacionRoleId | null;
  rememberChoice: boolean;
  onRememberChange: (remember: boolean) => void;
  onSelectRole: (role: CapacitacionRoleId) => void;
  /** Optional close handler when re-opened from an active workspace */
  onClose?: () => void;
  /** Live operational pulses shown as preview badges on each role card */
  pulse: RoleWorkspacePulseData | null;
  certAlerts: AlertasCertificadosResumen | null;
  todayOsis: ResumenOsisHoy | null;
  loadingLiveData?: boolean;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

export function RoleSelectorGate({
  userName,
  activeRole,
  rememberChoice,
  onRememberChange,
  onSelectRole,
  onClose,
  pulse,
  certAlerts,
  todayOsis,
  loadingLiveData = false,
}: RoleSelectorGateProps) {
  const [greeting] = useState<string>(() => getTimeGreeting());
  const [hoveredRole, setHoveredRole] = useState<ConcreteRoleId | null>(null);

  const firstName = userName
    ? toTitleCase(userName.split(" ")[0].split("@")[0])
    : null;

  const renderLivePill = (roleId: ConcreteRoleId) => {
    if (loadingLiveData) {
      return (
        <div className="h-6 w-36 rounded-full bg-slate-100 animate-pulse" />
      );
    }

    if (roleId === "coordinador") {
      const totalToday = todayOsis?.total ?? 0;
      const pendingToday = todayOsis?.pendientes ?? 0;
      if (pendingToday > 0) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
            {pendingToday} {pendingToday === 1 ? "curso hoy por confirmar" : "cursos hoy por confirmar"}
          </span>
        );
      }
      if (totalToday > 0) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            {totalToday} {totalToday === 1 ? "servicio hoy al día" : "servicios hoy al día"}
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
          <CalendarDays className="w-3 h-3 text-indigo-500" />
          {pulse?.upcomingTotal ?? 0} próximos en 7 días
        </span>
      );
    }

    if (roleId === "certificados") {
      const overdue = certAlerts?.totalVencidas72h ?? 0;
      const ready = certAlerts?.totalListasParaEmitir ?? 0;
      const pending = certAlerts?.totalPendientes ?? 0;

      if (overdue > 0) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertCircle className="w-3 h-3 text-rose-600" />
            {overdue} fuera de 72h{ready > 0 ? ` · ${ready} listas` : ""}
          </span>
        );
      }
      if (ready > 0) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            {ready} {ready === 1 ? "lista para emitir" : "listas para emitir"}
          </span>
        );
      }
      if (pending > 0) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3 text-amber-600" />
            {pending} en seguimiento 72h
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
          Emisión al día
        </span>
      );
    }

    // contenido
    const activeDesign = pulse?.contentPulse.solicitudesActivasTotal ?? 0;
    const totalCourses = pulse?.contentPulse.totalCursos ?? 0;
    if (activeDesign > 0) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <FilePlus2 className="w-3 h-3 text-emerald-600" />
          {activeDesign} {activeDesign === 1 ? "solicitud de diseño activa" : "solicitudes de diseño activas"}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-teal-50 text-teal-800 border border-teal-200">
        <Sparkles className="w-3 h-3 text-teal-600" />
        {totalCourses} cursos en catálogo
      </span>
    );
  };

  return (
    <div className="relative min-h-[calc(100vh-8rem)] flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 border border-slate-200/80 shadow-xs">
      {/* Subtle decorative ambient mesh blobs */}
      <div
        className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-indigo-200/30 blur-3xl transition-opacity duration-700"
        style={{ opacity: hoveredRole === "coordinador" ? 0.75 : 0.35 }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-20 right-1/4 w-80 h-80 rounded-full bg-amber-200/30 blur-3xl transition-opacity duration-700"
        style={{ opacity: hoveredRole === "certificados" ? 0.75 : 0.3 }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-emerald-200/30 blur-3xl transition-opacity duration-700"
        style={{ opacity: hoveredRole === "contenido" ? 0.75 : 0.35 }}
        aria-hidden="true"
      />

      {/* Close button if re-opened while already inside a workspace */}
      {onClose && activeRole && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-slate-600 hover:text-slate-900 border border-slate-200 text-xs font-semibold shadow-2xs transition-all"
        >
          <X className="w-3.5 h-3.5" />
          <span>Volver a {CAPACITACION_ROLES[activeRole].shortLabel}</span>
        </button>
      )}

      <div className="relative z-10 max-w-6xl mx-auto w-full">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white border border-slate-200/90 shadow-2xs text-xs font-semibold text-slate-600 mb-4">
            <span className="h-2 w-2 rounded-full bg-gradient-to-r from-blue-600 to-emerald-500" />
            <span>Departamento de Capacitación · Espacios de Trabajo</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-slate-900 tracking-tight leading-tight">
            {greeting}
            {firstName ? `, ${firstName}` : ""}
          </h1>

          <p className="text-slate-500 text-sm sm:text-base mt-3 leading-relaxed">
            Elige el espacio enfocado en tu rol para ver únicamente los paneles,
            alertas y herramientas que necesitas hoy — sin distracciones.
          </p>
        </div>

        {/* 3 Primary Role Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {PRIMARY_ROLE_IDS.map((roleId) => {
            const role = CAPACITACION_ROLES[roleId];
            const Icon = role.icon;
            const isCurrent = activeRole === roleId;

            return (
              <button
                key={roleId}
                type="button"
                onClick={() => onSelectRole(roleId)}
                onMouseEnter={() => setHoveredRole(roleId)}
                onMouseLeave={() => setHoveredRole(null)}
                className={`group relative text-left rounded-2xl bg-white/95 backdrop-blur-xs border transition-all duration-300 flex flex-col overflow-hidden cursor-pointer hover:-translate-y-1.5 hover:shadow-xl ${
                  isCurrent
                    ? `border-slate-300 ring-4 ${role.theme.ring} shadow-md`
                    : `border-slate-200/90 shadow-sm ${role.theme.borderHover}`
                }`}
              >
                {/* Top gradient bar */}
                <div
                  className={`h-1.5 w-full bg-gradient-to-r ${role.theme.gradient}`}
                />

                <div className="p-6 flex flex-col flex-1">
                  {/* Top row: Icon medallion + Live Pulse Badge */}
                  <div className="flex items-start justify-between gap-3 mb-5">
                    <div
                      className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${role.theme.gradient} flex items-center justify-center shadow-md group-hover:scale-105 group-hover:rotate-[-2deg] transition-transform duration-300 flex-shrink-0`}
                    >
                      <Icon className="w-7 h-7 text-white" />
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      {isCurrent && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-900 text-white">
                          Espacio actual
                        </span>
                      )}
                      {renderLivePill(roleId)}
                    </div>
                  </div>

                  {/* Role Title & Subtitle */}
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight mb-1 group-hover:text-slate-950">
                    {role.label}
                  </h2>
                  <p className={`text-xs font-semibold mb-3 ${role.theme.accentText}`}>
                    {role.subtitle}
                  </p>
                  <p className="text-sm text-slate-500 leading-relaxed mb-5">
                    {role.description}
                  </p>

                  {/* Feature Preview Chips */}
                  <div className="mt-auto">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                      Enfoque principal
                    </p>
                    <div className="flex flex-wrap gap-1.5 mb-6">
                      {role.highlights.map((chip) => (
                        <span
                          key={chip}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-50 group-hover:bg-slate-100/90 text-slate-700 border border-slate-200/80 text-[11px] font-medium transition-colors"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>

                    {/* CTA Footer */}
                    <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-800 group-hover:text-slate-950">
                        Entrar al espacio
                      </span>
                      <span
                        className={`w-8 h-8 rounded-xl bg-gradient-to-br ${role.theme.gradient} text-white flex items-center justify-center shadow-xs group-hover:translate-x-1 transition-transform`}
                      >
                        <ArrowRight className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom Utility Bar: Remember toggle + Vista Completa */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white/85 backdrop-blur-xs rounded-2xl border border-slate-200/90 px-5 py-3.5 shadow-2xs">
          <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberChoice}
              onChange={(e) => onRememberChange(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
            <span>
              Recordar mi espacio automáticamente{" "}
              <span className="text-slate-400 hidden sm:inline">
                (puedes cambiarlo en cualquier momento desde la barra superior)
              </span>
            </span>
          </label>

          <button
            type="button"
            onClick={() => onSelectRole("todos")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-700 hover:text-slate-900 text-xs font-bold border border-slate-200/80 transition-colors cursor-pointer flex-shrink-0"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Entrar a Vista Completa (Todos los módulos)</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
