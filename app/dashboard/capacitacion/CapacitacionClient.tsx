"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CapacitacionClientProps } from "@/types";
import { cachePortalData } from "@/lib/offline/portal-data-cache";
import { CertificadosNotificationsBanner } from "@/components/alerts/CertificadosNotificationsBanner";
import { OsisHoyBanner } from "@/components/alerts/OsisHoyBanner";
import { useCapacitacionRole } from "@/lib/navigation/capacitacion-role-context";
import {
  ROLE_SELECTOR_ENABLED,
  CAPACITACION_ROLES,
  ALL_ROLE_IDS,
  type CapacitacionRoleId,
} from "@/lib/navigation/capacitacion-roles";
import {
  getRoleWorkspacePulse,
  type RoleWorkspacePulseData,
} from "@/app/actions/role-workspace-pulse";
import {
  getOsisDeHoy,
  type ResumenOsisHoy,
} from "@/app/actions/alertas-servicios-hoy";
import { type AlertasCertificadosResumen } from "@/app/actions/alertas-certificados";
import { requestData as requestCertAlerts } from "@/lib/alertas-certificados-cache";
import { RoleSelectorGate } from "./components/RoleSelectorGate";
import { RoleWorkspaceView } from "./components/RoleWorkspaceView";
import {
  BookOpen,
  Award,
  UserCheck,
  Signature,
  FileCheck,
  ChevronRight,
  LayoutGrid,
  AlignLeft,
  BarChart3,
  FileStack,
  CalendarDays,
  Briefcase,
  Sparkles,
  ClipboardList,
  Gauge,
  KeyRound,
  ClipboardCheck,
  Mail,
  MailCheck,
  MapPin,
  Printer,
  Calculator,
  SlidersHorizontal,
} from "lucide-react";

type LucideIcon = typeof BookOpen;

interface MainCard {
  id: string;
  title: string;
  description: string;
  gradient: string;
  icon: LucideIcon;
  href: string;
  external?: boolean;
  subCards?: SubCard[];
}

interface SubCard {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href: string;
}

interface SubModule {
  id: string;
  title: string;
  icon: LucideIcon;
  href?: string;
}

interface Category {
  id: string;
  title: string;
  gradient: string;
  icon: LucideIcon;
  modules: SubModule[];
  /** Tailwind color name used for link hover accents */
  accent: string;
}

/** Maps accent names to the full set of Tailwind classes needed for links.
 *  Defined statically so Tailwind's JIT can detect them. */
const ACCENT_CLASSES: Record<
  string,
  {
    border: string;
    bg: string;
    icon: string;
    chevron: string;
  }
> = {
  emerald: {
    border: "hover:border-emerald-300",
    bg: "hover:bg-emerald-50/40",
    icon: "text-emerald-500",
    chevron: "group-hover/mod:text-emerald-500",
  },
  amber: {
    border: "hover:border-amber-300",
    bg: "hover:bg-amber-50/40",
    icon: "text-amber-500",
    chevron: "group-hover/mod:text-amber-500",
  },
  cyan: {
    border: "hover:border-cyan-300",
    bg: "hover:bg-cyan-50/40",
    icon: "text-cyan-500",
    chevron: "group-hover/mod:text-cyan-500",
  },
  violet: {
    border: "hover:border-violet-300",
    bg: "hover:bg-violet-50/40",
    icon: "text-violet-500",
    chevron: "group-hover/mod:text-violet-500",
  },
  slate: {
    border: "hover:border-slate-300",
    bg: "hover:bg-slate-50/40",
    icon: "text-slate-500",
    chevron: "group-hover/mod:text-slate-500",
  },
};

export default function CapacitacionClient({
  user,
  isAdmin = false,
}: CapacitacionClientProps) {
  const {
    role,
    hydrated,
    isSelectorOpen,
    rememberChoice,
    setRememberChoice,
    selectRole,
    openSelector,
    closeSelector,
  } = useCapacitacionRole();

  const [pulse, setPulse] = useState<RoleWorkspacePulseData | null>(null);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [certAlerts, setCertAlerts] = useState<AlertasCertificadosResumen | null>(
    null,
  );
  const [todayOsis, setTodayOsis] = useState<ResumenOsisHoy | null>(null);
  const [selectorLiveLoading, setSelectorLiveLoading] = useState(true);

  // Pre-cache dashboard structure and permissions for offline PWA navigation
  useEffect(() => {
    cachePortalData("dash_home", "dash_home", {
      user,
      isAdmin,
    }).catch(() => {});
  }, [user, isAdmin]);

  // Fetch workspace pulse (upcoming 7-day courses + content design requests)
  useEffect(() => {
    if (!ROLE_SELECTOR_ENABLED) return;
    let active = true;
    getRoleWorkspacePulse()
      .then((res) => {
        if (active) setPulse(res);
      })
      .catch((err) => {
        console.error("[CapacitacionClient] Error loading workspace pulse:", err);
      })
      .finally(() => {
        if (active) setPulseLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch live preview metrics for the Role Selector Gate cards (shares cert cache!)
  useEffect(() => {
    if (!ROLE_SELECTOR_ENABLED) return;
    if (!isSelectorOpen && role !== null) return;
    let active = true;
    Promise.allSettled([requestCertAlerts(), getOsisDeHoy()])
      .then(([certRes, todayRes]) => {
        if (!active) return;
        if (certRes.status === "fulfilled") setCertAlerts(certRes.value);
        if (todayRes.status === "fulfilled") setTodayOsis(todayRes.value);
      })
      .finally(() => {
        if (active) setSelectorLiveLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isSelectorOpen, role]);

  const userRecord = user as Record<string, unknown> | undefined;
  const userMetadata = userRecord?.user_metadata as
    | Record<string, unknown>
    | undefined;
  const userDisplayName =
    (typeof userMetadata?.name === "string" && userMetadata.name) ||
    (typeof userRecord?.name === "string" && userRecord.name) ||
    (typeof userRecord?.email === "string" && userRecord.email) ||
    null;

  // Classic full-view cards & categories (used when role === "todos")
  const mainCards: MainCard[] = [
    {
      id: "seguimiento",
      title: "Planificación y Ejecución de Servicios",
      description: "Seguimiento completo del proceso de servicios de capacitación",
      gradient: "from-blue-600 to-emerald-500",
      icon: CalendarDays,
      href: "/dashboard/capacitacion/seguimiento-servicios",
    },
    {
      id: "diseno",
      title: "Diseño y Desarrollo de Servicios",
      description: "Solicitudes de diseño de nuevos servicios",
      gradient: "from-indigo-500 to-blue-600",
      icon: ClipboardList,
      href: "/dashboard/capacitacion/nuevos-servicios",
    },
    {
      id: "reportes",
      title: "Reportes",
      description: "Estadísticas y reportes de capacitación",
      gradient: "from-rose-500 to-pink-600",
      icon: BarChart3,
      href: "/dashboard/capacitacion/reportes",
      subCards: [
        {
          id: "kpi",
          title: "KPI",
          description: "KPIs y reportes de capacitación",
          icon: BarChart3,
          href: "/dashboard/capacitacion/reportes",
        },
        {
          id: "indicadores",
          title: "Indicadores",
          description:
            "Gestión mensual de OSIs, 72 horas y contratación de facilitadores",
          icon: Gauge,
          href: "/dashboard/capacitacion/indicadores",
        },
        {
          id: "cobertura-geografica",
          title: "Cobertura Geográfica",
          description:
            "Auditoría geográfica de cursos, sedes y uso de aulas SHA",
          icon: MapPin,
          href: "/dashboard/capacitacion/cobertura-geografica",
        },
      ],
    },
  ];

  const categories: Category[] = [
    {
      id: "cursos",
      title: "Cursos",
      gradient: "from-emerald-500 to-teal-600",
      icon: BookOpen,
      accent: "emerald",
      modules: [
        { id: "gestion-cursos", title: "Gestión de Cursos", icon: BookOpen },
        {
          id: "gestion-plantillas-cursos",
          title: "Plantillas",
          icon: AlignLeft,
        },
      ],
    },
    {
      id: "certificados",
      title: "Certificados",
      gradient: "from-amber-500 to-orange-600",
      icon: Award,
      accent: "amber",
      modules: [
        { id: "generacion-certificado", title: "Generación", icon: Award },
        { id: "gestion-certificados", title: "Gestión", icon: FileStack },
        {
          id: "control-impresion",
          title: "Control de Impresión",
          icon: Printer,
        },
        {
          id: "calcular-impresion",
          title: "Calcular Certificados/Carnets por Imprimir (Est.)",
          icon: Calculator,
          href: "/dashboard/capacitacion/control-impresion?tab=calculadora",
        },
        ...(isAdmin
          ? [
              {
                id: "visibilidad-lotes-huerfanos",
                title: "Lotes sin OSI en PRISMA",
                icon: FileStack,
              },
            ]
          : []),
        ...(process.env.NODE_ENV === "development"
          ? [
              {
                id: "generacion-personalizada",
                title: "Gen. Personalizada",
                icon: Sparkles,
              },
            ]
          : []),
      ],
    },
    {
      id: "plantillas",
      title: "Plantillas",
      gradient: "from-cyan-500 to-teal-600",
      icon: LayoutGrid,
      accent: "cyan",
      modules: [
        {
          id: "plantillas-certificados",
          title: "Certificados",
          icon: FileCheck,
        },
        { id: "plantillas-carnets", title: "Carnets", icon: LayoutGrid },
        {
          id: "plantillas-email",
          title: "Plantillas de Email",
          icon: Mail,
        },
      ],
    },
    {
      id: "facilitadores",
      title: "Facilitadores",
      gradient: "from-violet-500 to-purple-600",
      icon: UserCheck,
      accent: "violet",
      modules: [
        { id: "gestion-de-facilitadores", title: "Gestión", icon: UserCheck },
        {
          id: "entrevista-facilitadores",
          title: "Entrevistas",
          icon: UserCheck,
        },
        { id: "gestion-de-firmas", title: "Firmas", icon: Signature },
        {
          id: "gestion-asignaciones",
          title: "Asignaciones y Credenciales",
          icon: KeyRound,
        },
        {
          id: "evaluacion-facilitadores",
          title: "Evaluación",
          icon: ClipboardCheck,
        },
        {
          id: "registro-correos",
          title: "Historial de Emails",
          icon: MailCheck,
        },
      ],
    },
    {
      id: "gestion",
      title: "OSI",
      gradient: "from-slate-500 to-gray-600",
      icon: Briefcase,
      accent: "slate",
      modules: [{ id: "gestion-osi", title: "Gestión de OSI", icon: Briefcase }],
    },
  ];

  // Brief shimmer before client localStorage hydration completes (dev-only)
  if (ROLE_SELECTOR_ENABLED && !hydrated) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <div className="w-10 h-10 rounded-2xl bg-slate-200 animate-pulse" />
          <p className="text-xs font-medium">Preparando tu espacio de trabajo...</p>
        </div>
      </div>
    );
  }

  // Show the full Role Selector Gate when no role is selected or user clicked "Cambiar Espacio" (dev-only)
  if (ROLE_SELECTOR_ENABLED && (isSelectorOpen || !role)) {
    return (
      <div className="max-w-7xl mx-auto">
        <RoleSelectorGate
          userName={userDisplayName}
          activeRole={role}
          rememberChoice={rememberChoice}
          onRememberChange={setRememberChoice}
          onSelectRole={(chosen) => selectRole(chosen)}
          onClose={role ? closeSelector : undefined}
          pulse={pulse}
          certAlerts={certAlerts}
          todayOsis={todayOsis}
          loadingLiveData={pulseLoading && selectorLiveLoading}
        />
      </div>
    );
  }

  const resolvedRole: CapacitacionRoleId =
    ROLE_SELECTOR_ENABLED && role ? role : "todos";
  const activeMeta = CAPACITACION_ROLES[resolvedRole];
  const ActiveIcon = activeMeta.icon;

  return (
    <div className={ROLE_SELECTOR_ENABLED ? "min-h-screen bg-gray-50/50" : "min-h-screen bg-gray-50 p-8"}>
      <div className="max-w-7xl mx-auto">
        {ROLE_SELECTOR_ENABLED ? (
          /* ── Workspace Header + Instant Role Switcher Bar (dev-only) ── */
          <div className="mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
            <div className="flex items-start sm:items-center gap-4">
              <div
                className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${activeMeta.theme.gradient} flex items-center justify-center shadow-sm flex-shrink-0`}
              >
                <ActiveIcon className="w-6 h-6 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                    {resolvedRole === "todos" ? "Capacitación" : activeMeta.label}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${activeMeta.theme.pillBg} ${activeMeta.theme.pillText} ${activeMeta.theme.pillBorder}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${activeMeta.theme.dot}`} />
                    {activeMeta.shortLabel}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  {activeMeta.subtitle}
                </p>
              </div>
            </div>

            {/* Right: Inline Role Switcher Pills + Selector Gate button */}
            <div className="flex items-center gap-2 flex-wrap">
              <div
                className="inline-flex items-center bg-slate-100/90 p-1 rounded-xl border border-slate-200/80 flex-wrap"
                role="tablist"
                aria-label="Cambiar espacio de trabajo"
              >
                {ALL_ROLE_IDS.map((id: CapacitacionRoleId) => {
                  const meta = CAPACITACION_ROLES[id];
                  const Icon = meta.icon;
                  const isSelected = resolvedRole === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => selectRole(id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isSelected
                          ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          isSelected ? meta.theme.accentText : "text-slate-400"
                        }`}
                      />
                      <span>{meta.shortLabel}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={openSelector}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                title="Abrir pantalla completa de selección de roles"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Selector</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mb-10">
            <h1 className="text-4xl font-extrabold text-gray-900 tracking-tight">
              Capacitación
            </h1>
            <p className="text-gray-500 mt-1">
              Gestión centralizada de los procesos de Capacitación
            </p>
          </div>
        )}

        {/* ── Render Role-Focused Workspace OR Classic Full View ── */}
        {ROLE_SELECTOR_ENABLED && resolvedRole !== "todos" ? (
          <RoleWorkspaceView
            roleId={resolvedRole}
            isAdmin={isAdmin}
            pulse={pulse}
            pulseLoading={pulseLoading}
            onSwitchRole={selectRole}
          />
        ) : (
          <>
            {/* Radar de Cursos y Servicios de Hoy */}
            <OsisHoyBanner />

            {/* Centro de Notificaciones de Certificados Pendientes */}
            <CertificadosNotificationsBanner />

            {/* Main process cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-8">
              {mainCards.map((card) => {
                const Icon = card.icon;

                if (card.subCards && card.subCards.length > 0) {
                  return (
                    <div
                      key={card.id}
                      className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm hover:shadow-md transition-shadow flex flex-col h-full group"
                    >
                      <div
                        className={`w-14 h-14 rounded-xl bg-gradient-to-br ${card.gradient} mb-4 flex items-center justify-center group-hover:scale-105 transition-transform`}
                      >
                        <Icon className="text-white w-7 h-7" />
                      </div>
                      <h3 className="text-lg font-bold text-gray-900 mb-2">
                        {card.title}
                      </h3>
                      <p className="text-sm text-gray-500 mb-4">
                        {card.description}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-auto">
                        {card.subCards.map((sub) => {
                          const SubIcon = sub.icon;
                          return (
                            <Link
                              key={sub.id}
                              href={sub.href}
                              className="flex flex-col gap-2 p-3 rounded-xl border border-gray-200 hover:border-rose-300 hover:bg-rose-50/40 transition-all group/sub"
                            >
                              <div className="flex items-center gap-2">
                                <SubIcon className="w-4 h-4 text-rose-500 flex-shrink-0" />
                                <span className="text-sm font-semibold text-gray-900">
                                  {sub.title}
                                </span>
                                <ChevronRight className="w-3.5 h-3.5 ml-auto text-gray-400 group-hover/sub:translate-x-0.5 group-hover/sub:text-rose-500 transition-transform" />
                              </div>
                              <p className="text-xs text-gray-500 leading-snug">
                                {sub.description}
                              </p>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                const content = (
                  <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm hover:shadow-md transition-shadow flex flex-col h-full group cursor-pointer">
                    <div
                      className={`w-14 h-14 rounded-xl bg-gradient-to-br ${card.gradient} mb-4 flex items-center justify-center group-hover:scale-105 transition-transform`}
                    >
                      <Icon className="text-white w-7 h-7" />
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 mb-2">
                      {card.title}
                    </h3>
                    <p className="text-sm text-gray-500 flex-1">
                      {card.description}
                    </p>
                    <div className="flex items-center gap-1 mt-4 text-sm font-medium text-gray-700 group-hover:text-gray-900">
                      Acceder
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                );

                if (card.external) {
                  return (
                    <a
                      key={card.id}
                      href={card.href}
                      target="_parent"
                      className="block h-full"
                    >
                      {content}
                    </a>
                  );
                }

                return (
                  <Link
                    key={card.id}
                    href={card.href}
                    className="block h-full"
                  >
                    {content}
                  </Link>
                );
              })}
            </div>

            {/* Category bar — compact horizontal bar with link cards */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-gray-100">
                {categories.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <div
                      key={cat.id}
                      className="flex-1 p-4 min-w-0 flex flex-col"
                    >
                      <div className="flex items-center gap-2 mb-3">
                        <div
                          className={`w-8 h-8 rounded-lg bg-gradient-to-br ${cat.gradient} flex items-center justify-center flex-shrink-0`}
                        >
                          <Icon className="text-white w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-bold text-gray-900 whitespace-nowrap">
                          {cat.title}
                        </h3>
                      </div>
                      <div className="flex flex-col gap-2 flex-1">
                        {cat.modules.map((mod) => {
                          const ModIcon = mod.icon;
                          const ac = ACCENT_CLASSES[cat.accent];
                          return (
                            <Link
                              key={mod.id}
                              href={
                                mod.href ?? `/dashboard/capacitacion/${mod.id}`
                              }
                              className={`flex flex-col gap-1.5 p-2.5 rounded-xl border border-gray-200 ${ac.border} ${ac.bg} transition-all group/mod`}
                            >
                              <div className="flex items-center gap-1.5">
                                <ModIcon
                                  className={`w-3.5 h-3.5 ${ac.icon} flex-shrink-0`}
                                />
                                <span className="text-xs font-semibold text-gray-900 truncate">
                                  {mod.title}
                                </span>
                                <ChevronRight
                                  className={`w-3 h-3 ml-auto text-gray-400 group-hover/mod:translate-x-0.5 ${ac.chevron} transition-transform flex-shrink-0`}
                                />
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
