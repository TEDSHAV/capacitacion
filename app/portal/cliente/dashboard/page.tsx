import { getClienteSession, getClienteMetrics, getClienteBatchesFiltered, getClienteFilterOptions, getClienteHiddenBatches, getClienteServiciosTecnicos } from "@/app/actions/cliente-portal";
import { redirect } from "next/navigation";
import { ClienteDashboardClient } from "./cliente-dashboard-client";
import type { ClienteMetrics, ClienteBatchSummary, ClienteFilterOptions, HiddenBatchSummary, ClienteServicioTecnicoRow } from "@/types";
import { createClient } from "@/utils/supabase/server";
import Image from "next/image";
import { Building2 } from "lucide-react";
import { toTitleCase } from "@/utils/string-utils";

export default async function ClienteDashboardPage() {
  const session = await getClienteSession();

  if (!session) {
    redirect("/portal/cliente/login");
  }

  const [metricsResult, batchesResult, filterOptionsResult, stReportsResult] =
    await Promise.all([
      getClienteMetrics(session.empresa_id),
      getClienteBatchesFiltered(session.empresa_id, { type: "all" }, 1, 10),
      getClienteFilterOptions(session.empresa_id),
      getClienteServiciosTecnicos(session.empresa_id).catch(() => ({ data: [] as ClienteServicioTecnicoRow[] })),
    ]);
  const metrics: ClienteMetrics = metricsResult.data || {
    totalCertificates: 0,
    totalCarnets: 0,
    totalParticipants: 0,
    courseWithMostParticipants: null,
    certificatesByCourse: [],
  };

  const batches: ClienteBatchSummary[] = batchesResult.data || [];
  const initialTotalCount: number = batchesResult.totalCount || 0;
  const initialStReports: ClienteServicioTecnicoRow[] = stReportsResult.data || [];
  console.log(`[DashboardPage] initialBatches nro_osi values:`, batches.map(b => b.nro_osi));
  const filterOptions: ClienteFilterOptions = filterOptionsResult.data || {
    courses: [],
    states: [],
    cities: [],
    sedes: [],
  };

  // Fetch hidden batches separately so a failure here doesn't crash the
  // entire dashboard page.
  let initialHiddenBatches: HiddenBatchSummary[] = [];
  try {
    const hiddenBatchesResult = await getClienteHiddenBatches(session.empresa_id);
    initialHiddenBatches = hiddenBatchesResult.data || [];
  } catch (err) {
    console.error("Error fetching hidden batches (non-fatal):", err);
  }

  let sedeName: string | null = null;
  if (session.id_ciudad) {
    const supabase = await createClient();
    const { data: cityData } = await supabase
      .from("cat_ciudades")
      .select("nombre_ciudad")
      .eq("id", session.id_ciudad)
      .single();
    sedeName = cityData?.nombre_ciudad || null;
  }

  return (
    <div className="max-w-6xl mx-auto py-6 sm:py-10 px-4">
      <header className="mb-6 sm:mb-10">
        <div className="flex items-center gap-4">
          {session.logo_url ? (
            <Image
              src={session.logo_url}
              alt={session.empresa_nombre}
              width={48}
              height={48}
              className="w-12 h-12 rounded-lg object-contain ring-1 ring-gray-200 bg-white p-1 shadow-sm shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-gray-100 ring-1 ring-gray-200 flex items-center justify-center shadow-sm shrink-0">
              <Building2 className="w-6 h-6 text-gray-400" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-bold text-gray-900 truncate">
              {session.empresa_nombre}
              {sedeName && (
                <span className="text-sm sm:text-lg font-medium text-gray-500 ml-2">
                  — Sede: {sedeName}
                </span>
              )}
            </h1>
            <p className="text-gray-600 text-sm sm:text-base">
              {session.display_name
                ? `Bienvenido, ${toTitleCase(session.display_name)}`
                : initialStReports.length > 0
                ? "Consulta de certificados, carnets e informes técnicos"
                : "Consulta de certificados y carnets"}
            </p>
          </div>
        </div>
      </header>

      <ClienteDashboardClient
        empresaId={session.empresa_id}
        initialMetrics={metrics}
        initialBatches={batches}
        initialTotalCount={initialTotalCount}
        filterOptions={filterOptions}
        showSedeFilter={!session.id_sede || (session.id_sede?.length ?? 0) > 1}
        showCiudadFilter={!session.id_sede}
        initialHiddenBatches={initialHiddenBatches}
        initialStReports={initialStReports}
      />
    </div>
  );
}
