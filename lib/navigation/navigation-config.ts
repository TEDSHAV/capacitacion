import {
  Home,
  ClipboardList,
  Award,
  BookOpen,
  Users,
  BarChart3,
  Gauge,
  FileStack,
  LayoutGrid,
  Signature,
  Calendar,
  KeyRound,
  FilePlus2,
  FileCheck,
  ClipboardCheck,
  Mail,
  MailCheck,
  UserCheck,
  ShieldCheck,
  Bell,
  MapPin,
  Printer,
  Calculator,
  IdCard,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  CAPACITACION_ROLES,
  type CapacitacionRoleId,
} from "./capacitacion-roles";

/**
 * Navigation configuration with STRICT ISOLATION between contexts.
 * Portal (facilitador/cliente) and Dashboard (admin) are completely separate.
 */

export type NavigationContext = "portal-facilitador" | "portal-cliente" | "dashboard";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: {
    count: number;
    color: "red" | "blue" | "amber" | "green";
  };
  children?: NavItem[];
  requiresOnline?: boolean;
  offlineAvailable?: boolean;
  external?: boolean;
  devOnly?: boolean;
}

export interface NavigationConfig {
  portal: {
    facilitador: NavItem[];
    cliente: NavItem[];
  };
  dashboard: NavItem[];
}

/**
 * Portal: Facilitador Navigation
 * ONLY links to /portal/facilitador/*
 * NOTE: Only pages that actually exist are listed here.
 */
const FACILITADOR_NAV: NavItem[] = [
  {
    id: "dashboard",
    label: "Mis Servicios",
    href: "/portal/facilitador/dashboard",
    icon: Home,
    offlineAvailable: true,
  },
];

/**
 * Portal: Cliente Navigation
 * ONLY links to /portal/cliente/*
 * NOTE: Only pages that actually exist are listed here.
 */
const CLIENTE_NAV: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/portal/cliente/dashboard",
    icon: Home,
    offlineAvailable: true,
  },
];

/**
 * Dashboard: Admin Navigation
 * ONLY links to /dashboard/*
 */
const DASHBOARD_NAV: NavItem[] = [
  {
    id: "home",
    label: "Home",
    href: "/dashboard/capacitacion",
    icon: Home,
    offlineAvailable: true,
  },
  {
    id: "planning",
    label: "Planificación y Ejecución",
    href: "#",
    icon: Calendar,
    offlineAvailable: true,
    children: [
      {
        id: "seguimiento",
        label: "Seguimiento de Servicios",
        href: "/dashboard/capacitacion/seguimiento-servicios",
        icon: Calendar,
        offlineAvailable: true,
      },
      {
        id: "gestion-osis",
        label: "Gestión OSIs",
        href: "/dashboard/capacitacion/gestion-osi",
        icon: ClipboardList,
        badge: { count: 0, color: "blue" },
        offlineAvailable: true,
      },
      {
        id: "auditoria-soportes",
        label: "Revisión de Documentos",
        href: "/dashboard/capacitacion/auditoria-soportes",
        icon: FileCheck,
        offlineAvailable: true,
      },
    ],
  },
  {
    id: "requisiciones",
    label: "Requisiciones",
    href: "#",
    icon: ClipboardList,
    children: [
      {
        id: "mis-requisiciones",
        label: "Mis Requisiciones",
        href: "/dashboard/capacitacion/requisiciones",
        icon: ClipboardList,
      },
      {
        id: "nueva-requisicion",
        label: "Nueva Requisición",
        href: "/dashboard/capacitacion/requisiciones/create",
        icon: FilePlus2,
      },
    ],
  },
  {
    id: "nuevos-servicios",
    label: "Nuevos Servicios",
    href: "/dashboard/capacitacion/nuevos-servicios",
    icon: FilePlus2,
    requiresOnline: true,
  },
  {
    id: "consulta-osi",
    label: "Consulta de OSIs",
    href: `${process.env.NEXT_PUBLIC_SHELL_URL || ""}/consulta-osi`,
    icon: FileCheck,
    external: true,
    requiresOnline: true,
  },
  {
    id: "reports",
    label: "Reportes",
    href: "#",
    icon: BarChart3,
    offlineAvailable: true,
    children: [
      {
        id: "kpi",
        label: "KPI",
        href: "/dashboard/capacitacion/reportes",
        icon: BarChart3,
        offlineAvailable: true,
      },
      {
        id: "indicadores",
        label: "Indicadores",
        href: "/dashboard/capacitacion/indicadores",
        icon: Gauge,
        offlineAvailable: true,
      },
      {
        id: "cobertura-geografica",
        label: "Cobertura Geográfica",
        href: "/dashboard/capacitacion/cobertura-geografica",
        icon: MapPin,
        offlineAvailable: true,
      },
    ],
  },
  {
    id: "certificates",
    label: "Certificados",
    href: "#",
    icon: Award,
    offlineAvailable: true,
    children: [
      {
        id: "notifications",
        label: "Notificaciones (72h)",
        href: "/dashboard/capacitacion/notificaciones",
        icon: Bell,
        offlineAvailable: true,
      },
      {
        id: "generation",
        label: "Generación",
        href: "/dashboard/capacitacion/generacion-certificado",
        icon: Award,
        requiresOnline: true,
      },
      {
        id: "management",
        label: "Gestión",
        href: "/dashboard/capacitacion/gestion-certificados",
        icon: FileStack,
        badge: { count: 0, color: "red" },
        offlineAvailable: true,
      },
      {
        id: "print-control",
        label: "Control de Impresión",
        href: "/dashboard/capacitacion/control-impresion",
        icon: Printer,
        requiresOnline: true,
      },
      {
        id: "print-calculator",
        label: "Calcular Certificados/Carnets por Imprimir (Est.)",
        href: "/dashboard/capacitacion/control-impresion?tab=calculadora",
        icon: Calculator,
        requiresOnline: true,
      },
      {
        id: "orphan-visibility",
        label: "Lotes sin OSI en PRISMA",
        href: "/dashboard/capacitacion/visibilidad-lotes-huerfanos",
        icon: FileStack,
        requiresOnline: true,
      },
    ],
  },
  {
    id: "courses",
    label: "Cursos",
    href: "#",
    icon: BookOpen,
    offlineAvailable: true,
    children: [
      {
        id: "course-management",
        label: "Gestión",
        href: "/dashboard/capacitacion/gestion-cursos",
        icon: BookOpen,
        offlineAvailable: true,
      },
      {
        id: "course-templates",
        label: "Plantillas",
        href: "/dashboard/capacitacion/gestion-plantillas-cursos",
        icon: LayoutGrid,
        offlineAvailable: true,
      },
      {
        id: "course-evaluations",
        label: "Evaluaciones",
        href: "/dashboard/capacitacion/gestion-examenes",
        icon: ClipboardCheck,
        offlineAvailable: true,
      },
    ],
  },
  {
    id: "facilitators",
    label: "Facilitadores",
    href: "#",
    icon: Users,
    offlineAvailable: true,
    children: [
      {
        id: "facilitator-management",
        label: "Gestión",
        href: "/dashboard/capacitacion/gestion-de-facilitadores",
        icon: Users,
        offlineAvailable: true,
      },
      {
        id: "cumplimiento-facilitadores",
        label: "Cumplimiento y Normativas",
        href: "/dashboard/capacitacion/cumplimiento-facilitadores",
        icon: ShieldCheck,
        offlineAvailable: true,
      },
      {
        id: "entrevista-facilitadores",
        label: "Entrevista de Facilitadores",
        href: "/dashboard/capacitacion/entrevista-facilitadores",
        icon: UserCheck,
        offlineAvailable: true,
      },
      {
        id: "signatures",
        label: "Firmas",
        href: "/dashboard/capacitacion/gestion-de-firmas",
        icon: Signature,
        offlineAvailable: true,
      },
      {
        id: "assignments-credentials",
        label: "Asignaciones y Credenciales",
        href: "/dashboard/capacitacion/gestion-asignaciones",
        icon: KeyRound,
        offlineAvailable: true,
      },
      {
        id: "facilitator-evaluation",
        label: "Evaluación de Facilitadores",
        href: "/dashboard/capacitacion/evaluacion-facilitadores",
        icon: ClipboardCheck,
        offlineAvailable: true,
      },
      {
        id: "email-history",
        label: "Historial de Emails",
        href: "/dashboard/capacitacion/registro-correos",
        icon: MailCheck,
        offlineAvailable: true,
      },
    ],
  },
  {
    id: "templates",
    label: "Plantillas",
    href: "#",
    icon: LayoutGrid,
    offlineAvailable: true,
    children: [
      {
        id: "plantillas-certificados",
        label: "Certificados",
        href: "/dashboard/capacitacion/plantillas-certificados",
        icon: FileCheck,
        offlineAvailable: true,
      },
      {
        id: "plantillas-carnets",
        label: "Carnets",
        href: "/dashboard/capacitacion/plantillas-carnets",
        icon: IdCard,
        offlineAvailable: true,
      },
      {
        id: "email-templates",
        label: "Plantillas de Email",
        href: "/dashboard/capacitacion/plantillas-email",
        icon: Mail,
        offlineAvailable: true,
      },
    ],
  },
];

/**
 * Dashboard: Negocios Restricted Navigation (analistas and coordinadores)
 * Links to /dashboard/capacitacion/gestion-de-facilitadores and /dashboard/capacitacion/registro-correos
 */
export const DASHBOARD_NEGOCIOS_NAV: NavItem[] = [
  {
    id: "facilitator-management",
    label: "Gestión de Facilitadores",
    href: "/dashboard/capacitacion/gestion-de-facilitadores",
    icon: Users,
    offlineAvailable: true,
  },
  {
    id: "email-history",
    label: "Historial de Asignación de Facilitadores",
    href: "/dashboard/capacitacion/registro-correos",
    icon: MailCheck,
    offlineAvailable: true,
  },
];

/**
 * Complete navigation configuration
 * STRICTLY ISOLATED: portal and dashboard never mix
 */
export const NAVIGATION_CONFIG: NavigationConfig = {
  portal: {
    facilitador: FACILITADOR_NAV,
    cliente: CLIENTE_NAV,
  },
  dashboard: DASHBOARD_NAV,
};

/**
 * Filter Dashboard navigation tree to match the active Capacitación role workspace.
 * Returns the full dashboard nav when role is "todos" or null.
 * Never affects portal contexts or isNegociosReadOnly.
 */
export function getDashboardNavForRole(
  role: CapacitacionRoleId | null | undefined,
  isNegociosReadOnly = false,
): NavItem[] {
  if (isNegociosReadOnly) return DASHBOARD_NEGOCIOS_NAV;
  if (!role || role === "todos") return NAVIGATION_CONFIG.dashboard;

  const allowed = new Set(CAPACITACION_ROLES[role].allowedNavIds);

  // Role-specific ordering of top-level groups so the most important section is first
  const groupPriority: Record<Exclude<CapacitacionRoleId, "todos">, string[]> = {
    coordinador: [
      "home",
      "planning",
      "reports",
      "facilitators",
      "requisiciones",
      "nuevos-servicios",
      "consulta-osi",
      "certificates",
      "courses",
      "templates",
    ],
    certificados: [
      "home",
      "certificates",
      "planning",
      "consulta-osi",
      "courses",
      "templates",
      "facilitators",
    ],
    contenido: [
      "home",
      "nuevos-servicios",
      "courses",
      "templates",
      "planning",
      "consulta-osi",
      "facilitators",
    ],
  };

  const filtered: NavItem[] = [];
  for (const item of NAVIGATION_CONFIG.dashboard) {
    if (item.children && item.children.length > 0) {
      const visibleChildren = item.children.filter((child) => allowed.has(child.id));
      if (visibleChildren.length > 0) {
        filtered.push({ ...item, children: visibleChildren });
      }
    } else if (allowed.has(item.id)) {
      filtered.push(item);
    }
  }

  const order = groupPriority[role];
  filtered.sort((a, b) => {
    const idxA = order.indexOf(a.id);
    const idxB = order.indexOf(b.id);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  return filtered;
}

/**
 * Get navigation for a specific context
 * Ensures strict isolation — no cross-context access
 */
export function getNavigationForContext(
  context: NavigationContext,
  isNegociosReadOnly = false,
  role?: CapacitacionRoleId | null,
): NavItem[] {
  switch (context) {
    case "portal-facilitador":
      return NAVIGATION_CONFIG.portal.facilitador;
    case "portal-cliente":
      return NAVIGATION_CONFIG.portal.cliente;
    case "dashboard":
      return getDashboardNavForRole(role, isNegociosReadOnly);
    default:
      return [];
  }
}

/**
 * Validate that a URL belongs to a context
 * Prevents accidental cross-context navigation
 */
export function validateUrlForContext(url: string, context: NavigationContext): boolean {
  switch (context) {
    case "portal-facilitador":
      return url.startsWith("/portal/facilitador");
    case "portal-cliente":
      return url.startsWith("/portal/cliente");
    case "dashboard":
      return url.startsWith("/dashboard");
    default:
      return false;
  }
}

/**
 * Get context from URL pathname
 * Automatically detects which context user is in
 */
export function getContextFromPathname(pathname: string): NavigationContext {
  if (pathname.startsWith("/portal/facilitador")) return "portal-facilitador";
  if (pathname.startsWith("/portal/cliente")) return "portal-cliente";
  if (pathname.startsWith("/dashboard")) return "dashboard";
  return "portal-facilitador"; // fallback
}

/**
 * Get context display info (name, color, etc.)
 */
export function getContextInfo(context: NavigationContext) {
  switch (context) {
    case "portal-facilitador":
      return {
        name: "Portal de Facilitadores",
        color: "blue",
        bgColor: "bg-blue-50",
        borderColor: "border-blue-200",
        textColor: "text-blue-900",
      };
    case "portal-cliente":
      return {
        name: "Portal de Clientes",
        color: "green",
        bgColor: "bg-green-50",
        borderColor: "border-green-200",
        textColor: "text-green-900",
      };
    case "dashboard":
      return {
        name: "Dashboard de Administración",
        color: "purple",
        bgColor: "bg-purple-50",
        borderColor: "border-purple-200",
        textColor: "text-purple-900",
      };
    default:
      return {
        name: "SHA Capacitación",
        color: "gray",
        bgColor: "bg-gray-50",
        borderColor: "border-gray-200",
        textColor: "text-gray-900",
      };
  }
}
