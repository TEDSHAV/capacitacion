"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Award,
  UserCheck,
  Signature,
  FileCheck,
  ChevronRight,
  ChevronDown,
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
  Bell,
  ShieldCheck,
  FilePlus2,
  ExternalLink,
  Calendar,
  IdCard,
  Layers,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  CAPACITACION_ROLES,
  type ConcreteRoleId,
  type CapacitacionRoleId,
} from "@/lib/navigation/capacitacion-roles";
import type { RoleWorkspacePulseData } from "@/app/actions/role-workspace-pulse";
import { OsisHoyBanner } from "@/components/alerts/OsisHoyBanner";
import { CertificadosNotificationsBanner } from "@/components/alerts/CertificadosNotificationsBanner";
import { UpcomingCoursesWidget } from "./UpcomingCoursesWidget";
import { ContentPulseWidget } from "./ContentPulseWidget";

interface HeroSubLink {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href: string;
}

interface HeroCard {
  id: string;
  title: string;
  description: string;
  gradient: string;
  icon: LucideIcon;
  href: string;
  badge?: string;
  subLinks?: HeroSubLink[];
}

interface ToolLink {
  id: string;
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  href: string;
  external?: boolean;
}

interface ToolGroup {
  id: string;
  title: string;
  gradient: string;
  icon: LucideIcon;
  accent: "indigo" | "amber" | "emerald" | "cyan" | "violet" | "slate" | "rose";
  items: ToolLink[];
}

const ACCENT_STYLES: Record<
  ToolGroup["accent"],
  {
    border: string;
    bg: string;
    icon: string;
    chevron: string;
  }
> = {
  indigo: {
    border: "hover:border-indigo-300",
    bg: "hover:bg-indigo-50/40",
    icon: "text-indigo-500",
    chevron: "group-hover/mod:text-indigo-500",
  },
  amber: {
    border: "hover:border-amber-300",
    bg: "hover:bg-amber-50/40",
    icon: "text-amber-500",
    chevron: "group-hover/mod:text-amber-500",
  },
  emerald: {
    border: "hover:border-emerald-300",
    bg: "hover:bg-emerald-50/40",
    icon: "text-emerald-500",
    chevron: "group-hover/mod:text-emerald-500",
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
    bg: "hover:bg-slate-50/60",
    icon: "text-slate-500",
    chevron: "group-hover/mod:text-slate-600",
  },
  rose: {
    border: "hover:border-rose-300",
    bg: "hover:bg-rose-50/40",
    icon: "text-rose-500",
    chevron: "group-hover/mod:text-rose-500",
  },
};

interface RoleWorkspaceViewProps {
  roleId: ConcreteRoleId;
  isAdmin: boolean;
  pulse: RoleWorkspacePulseData | null;
  pulseLoading: boolean;
  onSwitchRole: (role: CapacitacionRoleId) => void;
}

export function RoleWorkspaceView({
  roleId,
  isAdmin,
  pulse,
  pulseLoading,
  onSwitchRole,
}: RoleWorkspaceViewProps) {
  const [showOtherModules, setShowOtherModules] = useState(false);
  const shellUrl = process.env.NEXT_PUBLIC_SHELL_URL || "";
  const isDev = process.env.NODE_ENV === "development";

  // ── Per-Role Hero Cards & Curated Tool Groups ──
  const getWorkspaceContent = (): {
    heroCards: HeroCard[];
    toolGroups: ToolGroup[];
    otherQuickLinks: ToolLink[];
  } => {
    if (roleId === "coordinador") {
      return {
        heroCards: [
          {
            id: "seguimiento",
            title: "Planificación y Ejecución",
            description:
              "Supervisa el ciclo completo de cada servicio, asignaciones, sesiones y cierres operativos.",
            gradient: "from-blue-600 to-indigo-600",
            icon: CalendarDays,
            href: "/dashboard/capacitacion/seguimiento-servicios",
            badge: "Operación diaria",
          },
          {
            id: "reportes",
            title: "Reportes e Indicadores",
            description:
              "Monitorea métricas de gestión mensual, plazo de 72h, horas por facilitador y uso de sedes.",
            gradient: "from-rose-500 to-pink-600",
            icon: BarChart3,
            href: "/dashboard/capacitacion/reportes",
            subLinks: [
              {
                id: "kpi",
                title: "KPIs",
                description: "Reportes y métricas generales",
                icon: BarChart3,
                href: "/dashboard/capacitacion/reportes",
              },
              {
                id: "indicadores",
                title: "Indicadores",
                description: "Gestión mensual, 72h y horas",
                icon: Gauge,
                href: "/dashboard/capacitacion/indicadores",
              },
              {
                id: "cobertura",
                title: "Cobertura Geográfica",
                description: "Sedes y uso de aulas SHA",
                icon: MapPin,
                href: "/dashboard/capacitacion/cobertura-geografica",
              },
            ],
          },
          {
            id: "control-requisiciones",
            title: "Requisiciones y Control",
            description:
              "Gestiona requisiciones de honorarios, audita soportes entregados y atiende nuevos servicios.",
            gradient: "from-violet-600 to-purple-600",
            icon: ClipboardList,
            href: "/dashboard/capacitacion/requisiciones",
            subLinks: [
              {
                id: "requisiciones",
                title: "Mis Requisiciones",
                description: "Honorarios y solicitudes",
                icon: ClipboardList,
                href: "/dashboard/capacitacion/requisiciones",
              },
              {
                id: "nueva-req",
                title: "Nueva Requisición",
                description: "Crear orden de servicio/pago",
                icon: FilePlus2,
                href: "/dashboard/capacitacion/requisiciones/create",
              },
              {
                id: "auditoria",
                title: "Revisión de Soportes",
                description: "Cotejo de listas y notas",
                icon: FileCheck,
                href: "/dashboard/capacitacion/auditoria-soportes",
              },
            ],
          },
        ],
        toolGroups: [
          {
            id: "facilitadores",
            title: "Facilitadores y Talento",
            gradient: "from-violet-500 to-purple-600",
            icon: UserCheck,
            accent: "violet",
            items: [
              {
                id: "gestion-de-facilitadores",
                title: "Gestión de Facilitadores",
                icon: UserCheck,
                href: "/dashboard/capacitacion/gestion-de-facilitadores",
              },
              {
                id: "entrevista-facilitadores",
                title: "Entrevistas",
                icon: UserCheck,
                href: "/dashboard/capacitacion/entrevista-facilitadores",
              },
              {
                id: "cumplimiento-facilitadores",
                title: "Cumplimiento y Normativas",
                icon: ShieldCheck,
                href: "/dashboard/capacitacion/cumplimiento-facilitadores",
              },
              {
                id: "gestion-asignaciones",
                title: "Asignaciones y Credenciales",
                icon: KeyRound,
                href: "/dashboard/capacitacion/gestion-asignaciones",
              },
              {
                id: "evaluacion-facilitadores",
                title: "Evaluación de Facilitadores",
                icon: ClipboardCheck,
                href: "/dashboard/capacitacion/evaluacion-facilitadores",
              },
              {
                id: "gestion-de-firmas",
                title: "Firmas Digitales",
                icon: Signature,
                href: "/dashboard/capacitacion/gestion-de-firmas",
              },
              {
                id: "registro-correos",
                title: "Historial de Emails",
                icon: MailCheck,
                href: "/dashboard/capacitacion/registro-correos",
              },
            ],
          },
          {
            id: "osis-servicios",
            title: "OSIs y Nuevos Servicios",
            gradient: "from-slate-600 to-gray-700",
            icon: Briefcase,
            accent: "slate",
            items: [
              {
                id: "gestion-osi",
                title: "Gestión de OSI",
                icon: Briefcase,
                href: "/dashboard/capacitacion/gestion-osi",
              },
              {
                id: "consulta-osi",
                title: "Consulta de OSIs (PRISMA)",
                icon: ExternalLink,
                href: `${shellUrl}/consulta-osi`,
                external: true,
              },
              {
                id: "nuevos-servicios",
                title: "Diseño de Nuevos Servicios",
                icon: FilePlus2,
                href: "/dashboard/capacitacion/nuevos-servicios",
              },
              {
                id: "feriados",
                title: "Calendario de Feriados",
                icon: Calendar,
                href: "/dashboard/capacitacion/configuracion/feriados",
              },
            ],
          },
          {
            id: "supervision-cert-cursos",
            title: "Supervisión de Emisión y Cursos",
            gradient: "from-amber-500 to-orange-600",
            icon: Award,
            accent: "amber",
            items: [
              {
                id: "notificaciones",
                title: "Notificaciones 72h",
                icon: Bell,
                href: "/dashboard/capacitacion/notificaciones",
              },
              {
                id: "gestion-certificados",
                title: "Gestión de Certificados",
                icon: FileStack,
                href: "/dashboard/capacitacion/gestion-certificados",
              },
              {
                id: "control-impresion",
                title: "Control de Impresión",
                icon: Printer,
                href: "/dashboard/capacitacion/control-impresion",
              },
              {
                id: "gestion-cursos",
                title: "Gestión de Cursos",
                icon: BookOpen,
                href: "/dashboard/capacitacion/gestion-cursos",
              },
              {
                id: "plantillas-email",
                title: "Plantillas de Email",
                icon: Mail,
                href: "/dashboard/capacitacion/plantillas-email",
              },
            ],
          },
        ],
        otherQuickLinks: [
          {
            id: "generacion-certificado",
            title: "Generación de Certificados",
            icon: Award,
            href: "/dashboard/capacitacion/generacion-certificado",
          },
          {
            id: "gestion-plantillas-cursos",
            title: "Plantillas de Cursos",
            icon: AlignLeft,
            href: "/dashboard/capacitacion/gestion-plantillas-cursos",
          },
          {
            id: "gestion-examenes",
            title: "Evaluaciones Digitales",
            icon: ClipboardCheck,
            href: "/dashboard/capacitacion/gestion-examenes",
          },
          {
            id: "plantillas-certificados",
            title: "Plantillas de Certificados",
            icon: FileCheck,
            href: "/dashboard/capacitacion/plantillas-certificados",
          },
          {
            id: "plantillas-carnets",
            title: "Plantillas de Carnets",
            icon: IdCard,
            href: "/dashboard/capacitacion/plantillas-carnets",
          },
        ],
      };
    }

    if (roleId === "certificados") {
      return {
        heroCards: [
          {
            id: "generacion-certificado",
            title: "Generación de Certificados",
            description:
              "Emite certificados y carnets PVC para servicios ejecutados con asignación automática de control.",
            gradient: "from-amber-500 to-orange-600",
            icon: Award,
            href: "/dashboard/capacitacion/generacion-certificado",
            badge: "Acción principal",
          },
          {
            id: "gestion-certificados",
            title: "Gestión de Certificados y Lotes",
            description:
              "Consulta lotes emitidos, ajusta notas o datos de participantes y descarga paquetes PDF/ZIP.",
            gradient: "from-orange-500 to-rose-600",
            icon: FileStack,
            href: "/dashboard/capacitacion/gestion-certificados",
          },
          {
            id: "auditoria-soportes",
            title: "Revisión de Soportes",
            description:
              "Verifica listas de asistencia firmadas, calificaciones y registros fotográficos antes de emitir.",
            gradient: "from-emerald-500 to-teal-600",
            icon: FileCheck,
            href: "/dashboard/capacitacion/auditoria-soportes",
            badge: "Pre-emisión",
          },
        ],
        toolGroups: [
          {
            id: "plazos-impresion",
            title: "Plazos 72h e Impresión",
            gradient: "from-amber-500 to-orange-600",
            icon: Printer,
            accent: "amber",
            items: [
              {
                id: "notificaciones",
                title: "Centro de Alertas (72h)",
                icon: Bell,
                href: "/dashboard/capacitacion/notificaciones",
              },
              {
                id: "control-impresion",
                title: "Control de Impresión",
                icon: Printer,
                href: "/dashboard/capacitacion/control-impresion",
              },
              {
                id: "calcular-impresion",
                title: "Calcular Certificados/Carnets por Imprimir",
                icon: Calculator,
                href: "/dashboard/capacitacion/control-impresion?tab=calculadora",
              },
              ...(isAdmin
                ? [
                    {
                      id: "visibilidad-lotes-huerfanos",
                      title: "Lotes sin OSI en PRISMA",
                      icon: FileStack,
                      href: "/dashboard/capacitacion/visibilidad-lotes-huerfanos",
                    },
                  ]
                : []),
              ...(isDev
                ? [
                    {
                      id: "generacion-personalizada",
                      title: "Gen. Personalizada",
                      icon: Sparkles,
                      href: "/dashboard/capacitacion/generacion-personalizada",
                    },
                  ]
                : []),
            ],
          },
          {
            id: "consulta-operativa",
            title: "Consulta de OSIs y Cursos",
            gradient: "from-blue-600 to-sky-600",
            icon: Briefcase,
            accent: "indigo",
            items: [
              {
                id: "gestion-osi",
                title: "Gestión de OSI",
                icon: Briefcase,
                href: "/dashboard/capacitacion/gestion-osi",
              },
              {
                id: "consulta-osi",
                title: "Consulta de OSIs (PRISMA)",
                icon: ExternalLink,
                href: `${shellUrl}/consulta-osi`,
                external: true,
              },
              {
                id: "seguimiento-servicios",
                title: "Seguimiento de Servicios",
                icon: CalendarDays,
                href: "/dashboard/capacitacion/seguimiento-servicios",
              },
              {
                id: "gestion-cursos",
                title: "Catálogo de Cursos",
                icon: BookOpen,
                href: "/dashboard/capacitacion/gestion-cursos",
              },
            ],
          },
          {
            id: "plantillas-firmas",
            title: "Plantillas y Firmas",
            gradient: "from-cyan-500 to-teal-600",
            icon: LayoutGrid,
            accent: "cyan",
            items: [
              {
                id: "plantillas-certificados",
                title: "Plantillas de Certificados",
                icon: FileCheck,
                href: "/dashboard/capacitacion/plantillas-certificados",
              },
              {
                id: "plantillas-carnets",
                title: "Plantillas de Carnets",
                icon: IdCard,
                href: "/dashboard/capacitacion/plantillas-carnets",
              },
              {
                id: "gestion-de-firmas",
                title: "Firmas Digitales",
                icon: Signature,
                href: "/dashboard/capacitacion/gestion-de-firmas",
              },
            ],
          },
        ],
        otherQuickLinks: [
          {
            id: "indicadores-72h",
            title: "Indicador 72h (Histórico)",
            icon: Gauge,
            href: "/dashboard/capacitacion/indicadores?tab=72h",
          },
          {
            id: "gestion-de-facilitadores",
            title: "Directorio de Facilitadores",
            icon: UserCheck,
            href: "/dashboard/capacitacion/gestion-de-facilitadores",
          },
          {
            id: "reportes",
            title: "Reportes KPI",
            icon: BarChart3,
            href: "/dashboard/capacitacion/reportes",
          },
          {
            id: "gestion-plantillas-cursos",
            title: "Plantillas de Cursos",
            icon: AlignLeft,
            href: "/dashboard/capacitacion/gestion-plantillas-cursos",
          },
        ],
      };
    }

    // contenido
    return {
      heroCards: [
        {
          id: "nuevos-servicios",
          title: "Diseño y Desarrollo de Servicios",
          description:
            "Gestiona solicitudes de creación o actualización de nuevos cursos, programas y presentaciones.",
          gradient: "from-emerald-500 to-teal-600",
          icon: FilePlus2,
          href: "/dashboard/capacitacion/nuevos-servicios",
          badge: "Bandeja de diseño",
        },
        {
          id: "gestion-cursos",
          title: "Gestión de Cursos",
          description:
            "Administra el catálogo de cursos, contenido programático, objetivos, horas y fichas técnicas.",
          gradient: "from-teal-500 to-cyan-600",
          icon: BookOpen,
          href: "/dashboard/capacitacion/gestion-cursos",
        },
        {
          id: "gestion-plantillas-cursos",
          title: "Plantillas de Cursos",
          description:
            "Crea y mantén estructuras base reutilizables de contenido, títulos y formatos por empresa.",
          gradient: "from-cyan-600 to-blue-600",
          icon: AlignLeft,
          href: "/dashboard/capacitacion/gestion-plantillas-cursos",
        },
      ],
      toolGroups: [
        {
          id: "evaluaciones-contenido",
          title: "Evaluaciones y Material Didáctico",
          gradient: "from-emerald-500 to-teal-600",
          icon: ClipboardCheck,
          accent: "emerald",
          items: [
            {
              id: "gestion-examenes",
              title: "Evaluaciones Digitales (Bancos QR)",
              icon: ClipboardCheck,
              href: "/dashboard/capacitacion/gestion-examenes",
            },
            {
              id: "plantillas-certificados",
              title: "Plantillas de Certificados",
              icon: FileCheck,
              href: "/dashboard/capacitacion/plantillas-certificados",
            },
            {
              id: "plantillas-carnets",
              title: "Plantillas de Carnets",
              icon: IdCard,
              href: "/dashboard/capacitacion/plantillas-carnets",
            },
            {
              id: "plantillas-email",
              title: "Plantillas de Email",
              icon: Mail,
              href: "/dashboard/capacitacion/plantillas-email",
            },
          ],
        },
        {
          id: "referencia-contenido",
          title: "Referencia Operativa y SMEs",
          gradient: "from-slate-600 to-gray-700",
          icon: Briefcase,
          accent: "slate",
          items: [
            {
              id: "consulta-osi",
              title: "Consulta de OSIs (PRISMA)",
              icon: ExternalLink,
              href: `${shellUrl}/consulta-osi`,
              external: true,
            },
            {
              id: "seguimiento-servicios",
              title: "Seguimiento de Servicios",
              icon: CalendarDays,
              href: "/dashboard/capacitacion/seguimiento-servicios",
            },
            {
              id: "gestion-de-facilitadores",
              title: "Directorio de Facilitadores",
              icon: UserCheck,
              href: "/dashboard/capacitacion/gestion-de-facilitadores",
            },
          ],
        },
      ],
      otherQuickLinks: [
        {
          id: "gestion-osi",
          title: "Gestión de OSI",
          icon: Briefcase,
          href: "/dashboard/capacitacion/gestion-osi",
        },
        {
          id: "gestion-certificados",
          title: "Gestión de Certificados",
          icon: FileStack,
          href: "/dashboard/capacitacion/gestion-certificados",
        },
        {
          id: "reportes",
          title: "Reportes de Cursos",
          icon: BarChart3,
          href: "/dashboard/capacitacion/reportes",
        },
      ],
    };
  };

  const { heroCards, toolGroups, otherQuickLinks } = getWorkspaceContent();
  const roleMeta = CAPACITACION_ROLES[roleId];

  return (
    <div>
      {/* ── Role-Specific Live Radars ── */}
      {roleId === "coordinador" && (
        <>
          <OsisHoyBanner />
          <CertificadosNotificationsBanner />
        </>
      )}

      {roleId === "certificados" && (
        <>
          <CertificadosNotificationsBanner />
          <UpcomingCoursesWidget
            items={pulse?.upcomingCourses ?? []}
            total={pulse?.upcomingTotal ?? 0}
            loading={pulseLoading}
          />
          <OsisHoyBanner />
        </>
      )}

      {roleId === "contenido" && (
        <ContentPulseWidget
          pulse={pulse?.contentPulse ?? null}
          loading={pulseLoading}
        />
      )}

      {/* ── Primary Daily Actions (Hero Row) ── */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Tus tareas principales · {roleMeta.shortLabel}
        </h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-8">
        {heroCards.map((card) => {
          const Icon = card.icon;

          if (card.subLinks && card.subLinks.length > 0) {
            return (
              <div
                key={card.id}
                className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs hover:shadow-md transition-all flex flex-col h-full group"
              >
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div
                    className={`w-13 h-13 rounded-xl bg-gradient-to-br ${card.gradient} flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform`}
                  >
                    <Icon className="text-white w-6 h-6" />
                  </div>
                  {card.badge && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {card.badge}
                    </span>
                  )}
                </div>

                <h3 className="text-lg font-bold text-slate-900 mb-1.5">
                  {card.title}
                </h3>
                <p className="text-sm text-slate-500 mb-4 leading-relaxed">
                  {card.description}
                </p>

                <div className="space-y-2 mt-auto">
                  {card.subLinks.map((sub) => {
                    const SubIcon = sub.icon;
                    return (
                      <Link
                        key={sub.id}
                        href={sub.href}
                        className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/90 hover:border-indigo-300 hover:bg-indigo-50/40 transition-all group/sub"
                      >
                        <SubIcon className="w-4 h-4 text-slate-500 group-hover/sub:text-indigo-600 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {sub.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {sub.description}
                          </p>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover/sub:translate-x-0.5 group-hover/sub:text-indigo-600 transition-transform flex-shrink-0" />
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          }

          return (
            <Link key={card.id} href={card.href} className="block h-full">
              <div className="bg-white rounded-2xl p-6 border border-slate-200/80 hover:border-slate-300 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col h-full group cursor-pointer">
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div
                    className={`w-13 h-13 rounded-xl bg-gradient-to-br ${card.gradient} flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform`}
                  >
                    <Icon className="text-white w-6 h-6" />
                  </div>
                  {card.badge && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${roleMeta.theme.pillBg} ${roleMeta.theme.pillText} ${roleMeta.theme.pillBorder}`}
                    >
                      {card.badge}
                    </span>
                  )}
                </div>

                <h3 className="text-lg font-bold text-slate-900 mb-1.5">
                  {card.title}
                </h3>
                <p className="text-sm text-slate-500 flex-1 leading-relaxed">
                  {card.description}
                </p>

                <div className="flex items-center gap-1 mt-5 pt-3 border-t border-slate-100 text-sm font-semibold text-slate-700 group-hover:text-slate-950">
                  <span>Acceder</span>
                  <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* ── Curated Support Tools ── */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Herramientas y consultas de tu espacio
        </h2>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden mb-6">
        <div className="flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
          {toolGroups.map((group) => {
            const GroupIcon = group.icon;
            const ac = ACCENT_STYLES[group.accent];
            return (
              <div key={group.id} className="flex-1 p-5 min-w-0 flex flex-col">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <div
                    className={`w-8 h-8 rounded-lg bg-gradient-to-br ${group.gradient} flex items-center justify-center flex-shrink-0 shadow-2xs`}
                  >
                    <GroupIcon className="text-white w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {group.title}
                  </h3>
                </div>

                <div className="flex flex-col gap-2 flex-1">
                  {group.items.map((mod) => {
                    const ModIcon = mod.icon;
                    const inner = (
                      <div className="flex items-center gap-2">
                        <ModIcon
                          className={`w-3.5 h-3.5 ${ac.icon} flex-shrink-0`}
                        />
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {mod.title}
                        </span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 ml-auto text-slate-400 group-hover/mod:translate-x-0.5 ${ac.chevron} transition-transform flex-shrink-0`}
                        />
                      </div>
                    );

                    const className = `p-2.5 rounded-xl border border-slate-200/80 ${ac.border} ${ac.bg} transition-all group/mod`;

                    if (mod.external) {
                      return (
                        <a
                          key={mod.id}
                          href={mod.href}
                          target="_parent"
                          className={className}
                        >
                          {inner}
                        </a>
                      );
                    }

                    return (
                      <Link key={mod.id} href={mod.href} className={className}>
                        {inner}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Subtle Escape Hatch: Other Modules Disclosure ── */}
      <div className="rounded-2xl border border-dashed border-slate-300/90 bg-slate-50/70 px-5 py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowOtherModules((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <Layers className="w-4 h-4 text-slate-400" />
            <span>
              ¿Buscas una herramienta fuera de tu espacio? Ver otros módulos frecuentes
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                showOtherModules ? "rotate-180" : ""
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onSwitchRole("todos")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer self-start sm:self-auto"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Ver todos los módulos</span>
          </button>
        </div>

        {showOtherModules && (
          <div className="mt-3.5 pt-3.5 border-t border-slate-200/80 flex flex-wrap gap-2">
            {otherQuickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-medium transition-colors shadow-2xs"
                >
                  <Icon className="w-3.5 h-3.5 text-slate-400" />
                  <span>{item.title}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
