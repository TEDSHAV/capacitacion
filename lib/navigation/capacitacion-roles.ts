import {
  Compass,
  Award,
  Palette,
  LayoutGrid,
  type LucideIcon,
} from "lucide-react";

/** Feature flag: role selector and role-scoped workspaces are dev-only for now. */
export const ROLE_SELECTOR_ENABLED = process.env.NODE_ENV === "development";

export type CapacitacionRoleId =
  | "coordinador"
  | "certificados"
  | "contenido"
  | "todos";

export type ConcreteRoleId = Exclude<CapacitacionRoleId, "todos">;

export interface RoleDefinition {
  id: CapacitacionRoleId;
  shortLabel: string;
  label: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  /** Static Tailwind theme tokens so JIT always includes them */
  theme: {
    gradient: string;
    softBg: string;
    pillBg: string;
    pillText: string;
    pillBorder: string;
    ring: string;
    borderHover: string;
    accentText: string;
    dot: string;
  };
  /** Preview chips displayed on the Role Selector Gate cards */
  highlights: string[];
  /** Sidebar nav item IDs allowed in this role (for PWANavDrawer filtering) */
  allowedNavIds: string[];
}

export const CAPACITACION_ROLES: Record<CapacitacionRoleId, RoleDefinition> = {
  coordinador: {
    id: "coordinador",
    shortLabel: "Coordinación",
    label: "Coordinación de Capacitación",
    subtitle: "Dirección operativa, facilitadores, KPIs y control",
    description:
      "Planifica y supervisa la ejecución de cursos, gestiona el talento de facilitadores, aprueba requisiciones y monitorea los indicadores gerenciales del departamento.",
    icon: Compass,
    theme: {
      gradient: "from-blue-600 via-indigo-600 to-violet-600",
      softBg: "bg-indigo-50/70",
      pillBg: "bg-indigo-50",
      pillText: "text-indigo-700",
      pillBorder: "border-indigo-200",
      ring: "ring-indigo-500/20",
      borderHover: "hover:border-indigo-300",
      accentText: "text-indigo-600",
      dot: "bg-indigo-500",
    },
    highlights: [
      "Seguimiento de Servicios",
      "Radar de Cursos de Hoy",
      "KPIs e Indicadores",
      "Facilitadores y Normativas",
      "Requisiciones",
      "Cobertura Geográfica",
    ],
    allowedNavIds: [
      "home",
      "planning",
      "seguimiento",
      "gestion-osis",
      "auditoria-soportes",
      "consulta-osi",
      "reports",
      "kpi",
      "indicadores",
      "cobertura-geografica",
      "facilitators",
      "facilitator-management",
      "cumplimiento-facilitadores",
      "entrevista-facilitadores",
      "signatures",
      "assignments-credentials",
      "facilitator-evaluation",
      "email-history",
      "requisiciones",
      "mis-requisiciones",
      "nueva-requisicion",
      "nuevos-servicios",
      "certificates",
      "notifications",
      "management",
      "print-control",
      "courses",
      "course-management",
      "templates",
      "email-templates",
    ],
  },
  certificados: {
    id: "certificados",
    shortLabel: "Certificación",
    label: "Analista de Certificados",
    subtitle: "Emisión, cumplimiento 72h, soportes y agenda de cursos",
    description:
      "Enfócate en las OSIs vencidas y listas para emitir, revisa soportes de asistencia y notas, controla lotes de impresión y anticípate a los próximos cursos.",
    icon: Award,
    theme: {
      gradient: "from-amber-500 via-orange-500 to-rose-500",
      softBg: "bg-amber-50/70",
      pillBg: "bg-amber-50",
      pillText: "text-amber-800",
      pillBorder: "border-amber-200",
      ring: "ring-amber-500/20",
      borderHover: "hover:border-amber-300",
      accentText: "text-amber-600",
      dot: "bg-amber-500",
    },
    highlights: [
      "Alertas y Plazo 72h",
      "Próximos Cursos (7 días)",
      "Generación y Gestión",
      "Revisión de Soportes",
      "Control de Impresión",
      "Consulta de OSIs y Cursos",
    ],
    allowedNavIds: [
      "home",
      "certificates",
      "notifications",
      "generation",
      "management",
      "print-control",
      "print-calculator",
      "orphan-visibility",
      "planning",
      "auditoria-soportes",
      "seguimiento",
      "gestion-osis",
      "consulta-osi",
      "courses",
      "course-management",
      "facilitators",
      "signatures",
      "plantillas-certificados",
      "plantillas-carnets",
    ],
  },
  contenido: {
    id: "contenido",
    shortLabel: "Contenido y Diseño",
    label: "Analista de Contenido",
    subtitle: "Cursos, presentaciones, plantillas y evaluaciones",
    description:
      "Atiende solicitudes de diseño de nuevos cursos y presentaciones, actualiza el catálogo académico, estructura plantillas y crea bancos de evaluaciones digitales.",
    icon: Palette,
    theme: {
      gradient: "from-emerald-500 via-teal-500 to-cyan-600",
      softBg: "bg-emerald-50/70",
      pillBg: "bg-emerald-50",
      pillText: "text-emerald-800",
      pillBorder: "border-emerald-200",
      ring: "ring-emerald-500/20",
      borderHover: "hover:border-emerald-300",
      accentText: "text-emerald-600",
      dot: "bg-emerald-500",
    },
    highlights: [
      "Diseño de Nuevos Servicios",
      "Gestión de Cursos",
      "Plantillas de Cursos",
      "Evaluaciones Digitales",
      "Plantillas Visuales",
      "Consulta de OSIs",
    ],
    allowedNavIds: [
      "home",
      "nuevos-servicios",
      "courses",
      "course-management",
      "course-templates",
      "course-evaluations",
      "templates",
      "email-templates",
      "plantillas-certificados",
      "plantillas-carnets",
      "planning",
      "seguimiento",
      "consulta-osi",
      "facilitators",
      "facilitator-management",
    ],
  },
  todos: {
    id: "todos",
    shortLabel: "Vista Completa",
    label: "Vista Completa del Módulo",
    subtitle: "Acceso sin filtros a todas las herramientas de Capacitación",
    description:
      "Muestra el panel tradicional completo con todos los módulos, reportes, catálogos y utilidades administrativas del departamento.",
    icon: LayoutGrid,
    theme: {
      gradient: "from-slate-600 via-slate-700 to-slate-800",
      softBg: "bg-slate-100/80",
      pillBg: "bg-slate-100",
      pillText: "text-slate-700",
      pillBorder: "border-slate-200",
      ring: "ring-slate-400/20",
      borderHover: "hover:border-slate-300",
      accentText: "text-slate-600",
      dot: "bg-slate-500",
    },
    highlights: [
      "Todos los módulos",
      "Radar Completo",
      "Reportes y Certificados",
      "Cursos y Facilitadores",
    ],
    allowedNavIds: [],
  },
};

export const PRIMARY_ROLE_IDS: ConcreteRoleId[] = [
  "coordinador",
  "certificados",
  "contenido",
];

export const ALL_ROLE_IDS: CapacitacionRoleId[] = [
  "coordinador",
  "certificados",
  "contenido",
  "todos",
];

export function isValidCapacitacionRole(value: string | null | undefined): value is CapacitacionRoleId {
  return (
    value === "coordinador" ||
    value === "certificados" ||
    value === "contenido" ||
    value === "todos"
  );
}
