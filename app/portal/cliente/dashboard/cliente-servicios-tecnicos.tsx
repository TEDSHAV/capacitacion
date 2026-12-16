"use client";

import type { ClienteStDocumentosOverview } from "@/app/actions/st-documentos-cliente";
import { ClienteStFolderExplorer } from "./cliente-st-folder-explorer";

interface ClienteServiciosTecnicosProps {
  showSedeFilter?: boolean;
  stDocumentosOverview?: ClienteStDocumentosOverview;
}

export function ClienteServiciosTecnicos({
  showSedeFilter = false,
  stDocumentosOverview,
}: ClienteServiciosTecnicosProps) {
  const standaloneFolders = stDocumentosOverview?.standaloneRootFolders || [];

  return (
    <div className="space-y-5">
      <ClienteStFolderExplorer
        initialRootFolders={standaloneFolders}
        availableSedes={stDocumentosOverview?.sedes || []}
        showSedeFilter={showSedeFilter}
        title="Carpetas y Documentos por Mes / OSI"
        subtitle="Evaluaciones, informes técnicos y documentación asociada organizados por mes, OSI y sede"
      />
    </div>
  );
}
