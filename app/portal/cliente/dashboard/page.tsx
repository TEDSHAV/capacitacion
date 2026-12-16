import {
  getClienteSession,
  getClientePortalQuery,
  getClienteFilterOptions,
  getClienteHiddenBatches,
  getClienteServiciosTecnicos,
  getClienteUpcomingExpirations,
} from "@/app/actions/cliente-portal";
import {
  getClienteStDocumentosOverview,
  type ClienteStDocumentosOverview,
} from "@/app/actions/st-documentos-cliente";
import { redirect } from "next/navigation";
import { ClienteDashboardClient } from "./cliente-dashboard-client";
import type {
  ClienteMetrics,
  ClienteBatchSummary,
  ClienteFilterOptions,
  HiddenBatchSummary,
  ClienteServicioTecnicoRow,
  ClienteExpirationSummary,
} from "@/types";
import { createClient } from "@/utils/supabase/server";
import Image from "next/image";
import { Building2, MapPin, Clock } from "lucide-react";
import { toTitleCase } from "@/utils/string-utils";

export default async function ClienteDashboardPage() {
  const session = await getClienteSession();

  if (!session) {
    redirect("/portal/cliente/login");
  }

  const supabase = await createClient();

  // Fetch all dashboard data in a single parallel wave
  const [
    portalQueryResult,
    filterOptionsResult,
    expirationsResult,
    stReportsResult,
    stDocumentosResult,
    hiddenBatchesResult,
    locationNamesResult,
  ] = await Promise.all([
    getClientePortalQuery(session.empresa_id, { type: "all" }, 1, 10),
    getClienteFilterOptions(session.empresa_id),
    getClienteUpcomingExpirations(session.empresa_id).catch(() => ({
      data: undefined,
    })),
    getClienteServiciosTecnicos(session.empresa_id).catch(() => ({
      data: [] as ClienteServicioTecnicoRow[],
    })),
    getClienteStDocumentosOverview().catch(() => ({
      data: {
        reportFileCounts: {},
        standaloneRootFolders: [],
        totalStandaloneFiles: 0,
        sedes: [],
      } as ClienteStDocumentosOverview,
    })),
    getClienteHiddenBatches(session.empresa_id).catch(() => ({
      data: [] as HiddenBatchSummary[],
    })),
    (async () => {
      if (session.id_sede && session.id_sede.length > 0) {
        const { data } = await supabase
          .from("empresa_sedes")
          .select("nombre_sede")
          .in("id", session.id_sede)
          .eq("esta_activo", true)
          .order("nombre_sede", { ascending: true });
        return {
          sedes: (data || []).map((r) => r.nombre_sede).filter(Boolean) as string[],
          ciudad: null as string | null,
        };
      }
      if (session.id_ciudad) {
        const { data } = await supabase
          .from("cat_ciudades")
          .select("nombre_ciudad")
          .eq("id", session.id_ciudad)
          .maybeSingle();
        return {
          sedes: [] as string[],
          ciudad: (data?.nombre_ciudad as string) || null,
        };
      }
      return { sedes: [] as string[], ciudad: null as string | null };
    })(),
  ]);

  const metrics: ClienteMetrics = portalQueryResult.data?.metrics || {
    totalCertificates: 0,
    totalCarnets: 0,
    totalParticipants: 0,
    courseWithMostParticipants: null,
    certificatesByCourse: [],
  };

  const batches: ClienteBatchSummary[] = portalQueryResult.data?.batches || [];
  const initialTotalCount: number = portalQueryResult.data?.totalCount || 0;
  const initialStReports: ClienteServicioTecnicoRow[] = stReportsResult.data || [];
  const initialStDocumentos: ClienteStDocumentosOverview = stDocumentosResult.data || {
    reportFileCounts: {},
    standaloneRootFolders: [],
    totalStandaloneFiles: 0,
    sedes: [],
  };
  const initialHiddenBatches: HiddenBatchSummary[] = hiddenBatchesResult.data || [];

  const filterOptions: ClienteFilterOptions = filterOptionsResult.data || {
    courses: [],
    states: [],
    cities: [],
    sedes: [],
  };

  const expirations: ClienteExpirationSummary = expirationsResult.data || {
    expiredRecent: { certs: 0, carnets: 0 },
    urgent30: { certs: 0, carnets: 0 },
    soon60: { certs: 0, carnets: 0 },
    upcoming90: { certs: 0, carnets: 0 },
    totalAttentionCerts: 0,
    totalAttentionCarnets: 0,
    groups: [],
    monthlyTimeline: [],
  };

  // Highlight user/client display name prominently; company & sede are secondary context
  const primaryUserName = session.display_name
    ? toTitleCase(session.display_name)
    : session.username
      ? toTitleCase(session.username.replace(/[._-]+/g, " "))
      : session.empresa_nombre;

  const initials =
    primaryUserName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "C";

  const locationLabel =
    locationNamesResult.sedes.length > 0
      ? locationNamesResult.sedes.length <= 2
        ? locationNamesResult.sedes.join(" · ")
        : `${locationNamesResult.sedes[0]} +${locationNamesResult.sedes.length - 1} sedes`
      : locationNamesResult.ciudad;

  return (
    <div className="max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Light Architectural User-First Welcome Card */}
      <section className="relative bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] px-5 py-6 sm:px-7 sm:py-7 overflow-hidden">
        {/* Subtle decorative architectural dots on the right */}
        <div
          className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/3 opacity-[0.35] hidden sm:block"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
            backgroundSize: "18px 18px",
            maskImage: "linear-gradient(to left, black, transparent)",
            WebkitMaskImage: "linear-gradient(to left, black, transparent)",
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            {/* Prominent User Avatar Monogram */}
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center text-lg font-semibold tracking-tight shrink-0 shadow-xs">
              {initials}
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-600">
                Panel de Control
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 truncate">
                Bienvenido, {primaryUserName}
              </h1>

              {/* Secondary Company / Sede / Region Context */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                  {session.logo_url ? (
                    <Image
                      src={session.logo_url}
                      alt={session.empresa_nombre}
                      width={18}
                      height={18}
                      className="w-4.5 h-4.5 rounded object-contain bg-white ring-1 ring-slate-200 p-0.5 shrink-0"
                    />
                  ) : (
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="truncate max-w-[260px] sm:max-w-md">
                    {session.empresa_nombre}
                  </span>
                </span>

                {locationLabel && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      •
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{locationLabel}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Quick Context Indicators */}
          {initialHiddenBatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href="#servicios-pendientes"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50/70 hover:bg-amber-50 border border-amber-200/70 text-xs font-medium text-amber-800 transition-colors"
              >
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>
                  {initialHiddenBatches.length}{" "}
                  {initialHiddenBatches.length === 1
                    ? "lote pendiente de autorización"
                    : "lotes pendientes de autorización"}
                </span>
              </a>
            </div>
          )}
        </div>
      </section>

      <ClienteDashboardClient
        empresaId={session.empresa_id}
        empresaNombre={session.empresa_nombre}
        userDisplayName={primaryUserName}
        initialMetrics={metrics}
        initialBatches={batches}
        initialTotalCount={initialTotalCount}
        filterOptions={filterOptions}
        expirations={expirations}
        showSedeFilter={!session.id_sede || (session.id_sede?.length ?? 0) > 1}
        showCiudadFilter={!session.id_sede}
        initialHiddenBatches={initialHiddenBatches}
        initialStReports={initialStReports}
        stDocumentosOverview={initialStDocumentos}
      />
    </div>
  );
}
