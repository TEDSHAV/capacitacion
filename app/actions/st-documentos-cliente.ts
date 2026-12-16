"use server";

import { createAdminClient } from "@/utils/supabase/server";
import { getClienteSession } from "@/app/actions/cliente-portal";
import type { StArchivoRow, StCarpetaRow } from "@/types";

interface ClienteScope {
  empresa_id: number;
  id_sede: number[] | null;
  id_ciudad: number | null;
}

function isFolderAllowedForScope(
  folder: {
    id_empresa: number;
    id_sede: number | null;
    id_ciudad: number | null;
    visible_cliente: boolean;
  },
  scope: ClienteScope,
): boolean {
  if (Number(folder.id_empresa) !== scope.empresa_id) return false;
  if (!folder.visible_cliente) return false;

  // Folders with no sede/ciudad restriction are visible to the whole company
  if (scope.id_sede && scope.id_sede.length > 0) {
    if (folder.id_sede != null && !scope.id_sede.includes(Number(folder.id_sede))) {
      return false;
    }
  } else if (scope.id_ciudad) {
    if (folder.id_ciudad != null && Number(folder.id_ciudad) !== scope.id_ciudad) {
      return false;
    }
  }

  return true;
}

export interface ClienteStDocumentosOverview {
  /** Number of visible supporting files per st_portal_cliente_reportes.id */
  reportFileCounts: Record<string, number>;
  /** Standalone root folders (not tied to a specific report) visible to this client */
  standaloneRootFolders: StCarpetaRow[];
  /** Total visible supporting files across all standalone folders */
  totalStandaloneFiles: number;
}

/**
 * Purely additive overview of Servicios Técnicos folders & supporting files
 * for the authenticated client portal user. Gracefully returns empty results
 * if tables are empty or unavailable.
 */
export async function getClienteStDocumentosOverview(): Promise<{
  data: ClienteStDocumentosOverview;
  error?: string;
}> {
  const empty: ClienteStDocumentosOverview = {
    reportFileCounts: {},
    standaloneRootFolders: [],
    totalStandaloneFiles: 0,
  };

  const session = await getClienteSession();
  if (!session) {
    return { data: empty, error: "No autorizado" };
  }

  try {
    const supabase = await createAdminClient();

    const [{ data: folders, error: foldersError }, { data: files, error: filesError }] =
      await Promise.all([
        supabase
          .from("st_carpetas")
          .select(
            "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, visible_cliente, created_at, updated_at",
          )
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true)
          .order("nombre", { ascending: true }),
        supabase
          .from("st_archivos")
          .select("id, carpeta_id, size_bytes")
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true)
          .is("deleted_at", null),
      ]);

    if (foldersError || filesError) {
      const msg = String(foldersError?.message || filesError?.message || "").toLowerCase();
      if (msg.includes("st_carpetas") || msg.includes("st_archivos")) {
        return { data: empty };
      }
      return { data: empty, error: foldersError?.message || filesError?.message };
    }

    const scope: ClienteScope = {
      empresa_id: session.empresa_id,
      id_sede: session.id_sede ?? null,
      id_ciudad: session.id_ciudad ?? null,
    };

    const allowedFolders = (folders || []).filter((f) =>
      isFolderAllowedForScope(f, scope),
    );
    const folderById = new Map(allowedFolders.map((f) => [f.id, f]));

    // Ensure every folder's ancestor chain is also allowed
    const validFolderIds = new Set<string>();
    const rootIdForFolder = new Map<string, string>();
    const reporteIdForFolder = new Map<string, string | null>();

    for (const f of allowedFolders) {
      let curr: (typeof allowedFolders)[number] | undefined = f;
      let valid = true;
      let root = f;
      let inheritedReporteId: string | null = f.id_reporte;
      let depth = 0;

      while (curr && depth < 32) {
        if (!folderById.has(curr.id)) {
          valid = false;
          break;
        }
        root = curr;
        if (!inheritedReporteId && curr.id_reporte) {
          inheritedReporteId = curr.id_reporte;
        }
        curr = curr.parent_id ? folderById.get(curr.parent_id) : undefined;
        depth++;
      }

      if (valid) {
        validFolderIds.add(f.id);
        rootIdForFolder.set(f.id, root.id);
        reporteIdForFolder.set(f.id, inheritedReporteId);
      }
    }

    const fileCountsByRoot = new Map<string, number>();
    const sizeByRoot = new Map<string, number>();
    const reportFileCounts: Record<string, number> = {};
    let totalStandaloneFiles = 0;

    for (const file of files || []) {
      if (!validFolderIds.has(file.carpeta_id)) continue;
      const rootId = rootIdForFolder.get(file.carpeta_id)!;
      const repId = reporteIdForFolder.get(file.carpeta_id);

      fileCountsByRoot.set(rootId, (fileCountsByRoot.get(rootId) || 0) + 1);
      sizeByRoot.set(
        rootId,
        (sizeByRoot.get(rootId) || 0) + Number(file.size_bytes || 0),
      );

      if (repId) {
        reportFileCounts[repId] = (reportFileCounts[repId] || 0) + 1;
      } else {
        totalStandaloneFiles++;
      }
    }

    const childCountByParent = new Map<string, number>();
    for (const f of allowedFolders) {
      if (f.parent_id && validFolderIds.has(f.id)) {
        childCountByParent.set(
          f.parent_id,
          (childCountByParent.get(f.parent_id) || 0) + 1,
        );
      }
    }

    const standaloneRootFolders: StCarpetaRow[] = allowedFolders
      .filter((f) => f.parent_id === null && f.id_reporte === null && validFolderIds.has(f.id))
      .map((f) => ({
        ...f,
        file_count: fileCountsByRoot.get(f.id) || 0,
        subfolder_count: childCountByParent.get(f.id) || 0,
        total_size_bytes: sizeByRoot.get(f.id) || 0,
      }));

    return {
      data: {
        reportFileCounts,
        standaloneRootFolders,
        totalStandaloneFiles,
      },
    };
  } catch (err) {
    console.warn("[getClienteStDocumentosOverview] Non-fatal error:", err);
    return { data: empty };
  }
}

export interface ClienteStFolderContents {
  currentFolder: StCarpetaRow | null;
  breadcrumbs: { id: string; nombre: string }[];
  subfolders: StCarpetaRow[];
  files: StArchivoRow[];
}

/**
 * Fetch subfolders and files for either a specific carpetaId OR a specific reporteId.
 */
export async function getClienteStFolderContents(params: {
  folderId?: string | null;
  reporteId?: string | null;
}): Promise<{ data: ClienteStFolderContents | null; error?: string }> {
  const session = await getClienteSession();
  if (!session) {
    return { data: null, error: "No autorizado" };
  }

  try {
    const supabase = await createAdminClient();
    const scope: ClienteScope = {
      empresa_id: session.empresa_id,
      id_sede: session.id_sede ?? null,
      id_ciudad: session.id_ciudad ?? null,
    };

    const { data: allFolders, error: fErr } = await supabase
      .from("st_carpetas")
      .select(
        "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, visible_cliente, created_at, updated_at",
      )
      .eq("id_empresa", session.empresa_id)
      .eq("visible_cliente", true)
      .order("nombre", { ascending: true });

    if (fErr) {
      return { data: null, error: fErr.message };
    }

    const allowedFolders = (allFolders || []).filter((f) =>
      isFolderAllowedForScope(f, scope),
    );
    const folderById = new Map(allowedFolders.map((f) => [f.id, f]));

    let targetFolder: StCarpetaRow | null = null;
    let subfolders: StCarpetaRow[] = [];
    let files: StArchivoRow[] = [];
    const breadcrumbs: { id: string; nombre: string }[] = [];

    if (params.folderId) {
      const found = folderById.get(params.folderId);
      if (!found) {
        return { data: null, error: "Carpeta no encontrada o sin acceso" };
      }

      // Build breadcrumbs up to root and verify every ancestor is allowed
      let curr: (typeof allowedFolders)[number] | undefined = found;
      let depth = 0;
      while (curr && depth < 32) {
        breadcrumbs.unshift({ id: curr.id, nombre: curr.nombre });
        if (curr.parent_id && !folderById.has(curr.parent_id)) {
          return { data: null, error: "Sin acceso a esta carpeta" };
        }
        curr = curr.parent_id ? folderById.get(curr.parent_id) : undefined;
        depth++;
      }

      targetFolder = found;
      subfolders = allowedFolders.filter((f) => f.parent_id === found.id);

      const { data: folderFiles, error: filesErr } = await supabase
        .from("st_archivos")
        .select(
          "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
        )
        .eq("carpeta_id", found.id)
        .eq("id_empresa", session.empresa_id)
        .eq("visible_cliente", true)
        .is("deleted_at", null)
        .order("es_informe_principal", { ascending: false })
        .order("nombre", { ascending: true });

      if (filesErr) {
        return { data: null, error: filesErr.message };
      }
      files = (folderFiles || []) as StArchivoRow[];
    } else if (params.reporteId) {
      // Find root folder(s) attached to this report
      const reportRoots = allowedFolders.filter(
        (f) => f.id_reporte === params.reporteId && f.parent_id === null,
      );

      if (reportRoots.length === 1) {
        const root = reportRoots[0];
        targetFolder = root;
        breadcrumbs.push({ id: root.id, nombre: root.nombre });
        subfolders = allowedFolders.filter((f) => f.parent_id === root.id);

        const { data: folderFiles, error: filesErr } = await supabase
          .from("st_archivos")
          .select(
            "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
          )
          .eq("carpeta_id", root.id)
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true)
          .is("deleted_at", null)
          .order("es_informe_principal", { ascending: false })
          .order("nombre", { ascending: true });

        if (filesErr) {
          return { data: null, error: filesErr.message };
        }
        files = (folderFiles || []) as StArchivoRow[];
      } else {
        subfolders = reportRoots;
        files = [];
      }
    } else {
      subfolders = allowedFolders.filter(
        (f) => f.parent_id === null && f.id_reporte === null,
      );
      files = [];
    }

    // Attach direct file/subfolder counts to each subfolder for clean UI badges
    if (subfolders.length > 0) {
      const subIds = subfolders.map((s) => s.id);
      const { data: subFiles } = await supabase
        .from("st_archivos")
        .select("carpeta_id, size_bytes")
        .in("carpeta_id", subIds)
        .eq("visible_cliente", true)
        .is("deleted_at", null);

      const countMap = new Map<string, number>();
      const sizeMap = new Map<string, number>();
      for (const sf of subFiles || []) {
        countMap.set(sf.carpeta_id, (countMap.get(sf.carpeta_id) || 0) + 1);
        sizeMap.set(
          sf.carpeta_id,
          (sizeMap.get(sf.carpeta_id) || 0) + Number(sf.size_bytes || 0),
        );
      }

      subfolders = subfolders.map((s) => ({
        ...s,
        file_count: countMap.get(s.id) || 0,
        subfolder_count: allowedFolders.filter((f) => f.parent_id === s.id).length,
        total_size_bytes: sizeMap.get(s.id) || 0,
      }));
    }

    return {
      data: {
        currentFolder: targetFolder,
        breadcrumbs,
        subfolders,
        files,
      },
    };
  } catch (err) {
    console.error("[getClienteStFolderContents] Error:", err);
    return { data: null, error: "Error al cargar los archivos" };
  }
}
