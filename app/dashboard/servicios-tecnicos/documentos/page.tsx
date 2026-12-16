import { getAdminStInitData } from "@/app/actions/st-documentos-admin";
import { StDocumentosManagerClient } from "./st-documentos-manager-client";

export const dynamic = "force-dynamic";

export default async function StDocumentosAdminPage() {
  const { empresas, storageSummary } = await getAdminStInitData();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <StDocumentosManagerClient
        empresas={empresas}
        initialStorageSummary={storageSummary}
      />
    </div>
  );
}
