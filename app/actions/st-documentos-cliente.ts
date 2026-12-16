"use server";

import { createAdminClient } from "@/utils/supabase/server";
import { getClienteSession } from "@/app/actions/cliente-portal";
import { isMonthFolderName } from "@/lib/st-documentos-utils";
import type { StArchivoRow, StCarpetaRow } from "@/types";

export interface ClienteScope {
  empresa_id: number;
  id_sede: number[] | null;
  id_ciudad: number | null;
}

interface ResolvedFolderMeta {
  folder: StCarpetaRow;
  rootId: string;
  effectiveSede: number | null;
  effectiveCiudad: number | null;
  effectiveReporte: string | null;
  effectiveMes: string | null;
  /** True when the folder's own/inherited sede/ciudad satisfies the client's scope */
  directlyAllowedFiles: boolean;
  /** True when either directlyAllowedFiles OR it is an ancestor container (e.g. Month folder) of a directly allowed folder */
  navigable: boolean;
}

/**
 * Resolves effective inherited sede/ciudad/reporte/mes across the folder tree and
 * enforces strict sede/ciudad isolation:
 * - Sede-scoped clients ONLY see folders assigned to their sede(s) (plus shared Month
 *   container folders that hold at least one folder for their sede).
 * - Company-wide clients see all visible folders for their company.
 */
function buildScopedFolderGraph(
  rawFolders: StCarpetaRow[],
  scope: ClienteScope,
  sedeNameById: Map<number, string>,
): Map<string, ResolvedFolderMeta> {
  const visibleById = new Map<string, StCarpetaRow>();
  for (const f of rawFolders) {
    if (Number(f.id_empresa) === scope.empresa_id && f.visible_cliente) {
      visibleById.set(f.id, f);
    }
  }

  const metaById = new Map<string, ResolvedFolderMeta>();

  for (const f of visibleById.values()) {
    let curr: StCarpetaRow | undefined = f;
    let validChain = true;
    let root = f;
    let effectiveSede: number | null = null;
    let effectiveCiudad: number | null = null;
    let effectiveReporte: string | null = null;
    let effectiveMes: string | null = null;
    let depth = 0;

    while (curr && depth < 32) {
      if (!visibleById.has(curr.id)) {
        validChain = false;
        break;
      }
      root = curr;
      if (effectiveSede == null && curr.id_sede != null) {
        effectiveSede = Number(curr.id_sede);
      }
      if (effectiveCiudad == null && curr.id_ciudad != null) {
        effectiveCiudad = Number(curr.id_ciudad);
      }
      if (!effectiveReporte && curr.id_reporte) {
        effectiveReporte = curr.id_reporte;
      }
      if (!effectiveMes) {
        effectiveMes = curr.mes_servicio || isMonthFolderName(curr.nombre);
      }
      curr = curr.parent_id ? visibleById.get(curr.parent_id) : undefined;
      depth++;
    }

    if (!validChain) continue;

    let directlyAllowed = true;
    if (scope.id_sede && scope.id_sede.length > 0) {
      directlyAllowed =
        effectiveSede != null && scope.id_sede.includes(effectiveSede);
    } else if (scope.id_ciudad) {
      directlyAllowed =
        effectiveCiudad != null && effectiveCiudad === scope.id_ciudad;
    }

    const enriched: StCarpetaRow = {
      ...f,
      id_sede: effectiveSede,
      id_ciudad: effectiveCiudad,
      mes_servicio: effectiveMes,
      sede_nombre:
        effectiveSede != null ? sedeNameById.get(effectiveSede) || null : null,
    };

    metaById.set(f.id, {
      folder: enriched,
      rootId: root.id,
      effectiveSede,
      effectiveCiudad,
      effectiveReporte,
      effectiveMes,
      directlyAllowedFiles: directlyAllowed,
      navigable: directlyAllowed,
    });
  }

  // Mark shared container ancestors (e.g. Month folders with id_sede = null) as navigable
  // ONLY if they contain at least one directlyAllowed descendant (and don't already belong to a different sede!)
  for (const meta of metaById.values()) {
    if (!meta.directlyAllowedFiles) continue;
    let parentId = meta.folder.parent_id;
    let depth = 0;
    while (parentId && depth < 32) {
      const parentMeta = metaById.get(parentId);
      if (!parentMeta) break;
      // Only unlock containers that aren't explicitly locked to a different sede/ciudad
      const conflictsWithSede =
        scope.id_sede &&
        scope.id_sede.length > 0 &&
        parentMeta.effectiveSede != null &&
        !scope.id_sede.includes(parentMeta.effectiveSede);
      const conflictsWithCiudad =
        !scope.id_sede?.length &&
        scope.id_ciudad &&
        parentMeta.effectiveCiudad != null &&
        parentMeta.effectiveCiudad !== scope.id_ciudad;

      if (conflictsWithSede || conflictsWithCiudad) break;
      parentMeta.navigable = true;
      parentId = parentMeta.folder.parent_id;
      depth++;
    }
  }

  return metaById;
}

function sortClientFolders(list: StCarpetaRow[]): StCarpetaRow[] {
  return [...list].sort((a, b) => {
    const aMonthRoot = isMonthFolderName(a.nombre);
    const bMonthRoot = isMonthFolderName(b.nombre);
    if (aMonthRoot && bMonthRoot) {
      return bMonthRoot.localeCompare(aMonthRoot);
    }
    if (Boolean(aMonthRoot) !== Boolean(bMonthRoot)) {
      return aMonthRoot ? -1 : 1;
    }
    return a.nombre.localeCompare(b.nombre, "es");
  });
}

export interface ClienteStDocumentosOverview {
  reportFileCounts: Record<string, number>;
  standaloneRootFolders: StCarpetaRow[];
  totalStandaloneFiles: number;
  sedes: { id: number; nombre: string }[];
}

export async function getClienteStDocumentosOverview(): Promise<{
  data: ClienteStDocumentosOverview;
  error?: string;
}> {
  const empty: ClienteStDocumentosOverview = {
    reportFileCounts: {},
    standaloneRootFolders: [],
    totalStandaloneFiles: 0,
    sedes: [],
  };

  const session = await getClienteSession();
  if (!session) {
    return { data: empty, error: "No autorizado" };
  }

  try {
    const supabase = await createAdminClient();

    const [
      { data: folders, error: foldersError },
      { data: files, error: filesError },
      { data: sedesData },
    ] = await Promise.all([
      supabase
        .from("st_carpetas")
        .select(
          "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, mes_servicio, visible_cliente, created_at, updated_at",
        )
        .eq("id_empresa", session.empresa_id)
        .eq("visible_cliente", true),
      supabase
        .from("st_archivos")
        .select("id, carpeta_id, size_bytes")
        .eq("id_empresa", session.empresa_id)
        .eq("visible_cliente", true)
        .is("deleted_at", null),
      supabase
        .from("empresa_sedes")
        .select("id, nombre_sede")
        .eq("id_empresa", session.empresa_id)
        .eq("esta_activo", true)
        .order("nombre_sede", { ascending: true }),
    ]);

    if (foldersError || filesError) {
      const msg = String(
        foldersError?.message || filesError?.message || "",
      ).toLowerCase();
      if (msg.includes("st_carpetas") || msg.includes("st_archivos")) {
        return { data: empty };
      }
      return {
        data: empty,
        error: foldersError?.message || filesError?.message,
      };
    }

    const sedesList = (sedesData || []).map((s) => ({
      id: Number(s.id),
      nombre: s.nombre_sede || "",
    }));
    const sedeNameById = new Map(sedesList.map((s) => [s.id, s.nombre]));

    const scope: ClienteScope = {
      empresa_id: session.empresa_id,
      id_sede: session.id_sede ?? null,
      id_ciudad: session.id_ciudad ?? null,
    };

    const metaById = buildScopedFolderGraph(
      (folders || []) as StCarpetaRow[],
      scope,
      sedeNameById,
    );

    const fileCountsByRoot = new Map<string, number>();
    const sizeByRoot = new Map<string, number>();
    const sedesByRoot = new Map<string, Set<number>>();
    const reportFileCounts: Record<string, number> = {};
    let totalStandaloneFiles = 0;

    for (const meta of metaById.values()) {
      if (meta.navigable && meta.effectiveSede != null) {
        const set = sedesByRoot.get(meta.rootId) || new Set<number>();
        set.add(meta.effectiveSede);
        sedesByRoot.set(meta.rootId, set);
      }
    }

    for (const file of files || []) {
      const meta = metaById.get(file.carpeta_id);
      if (!meta || !meta.directlyAllowedFiles) continue;

      fileCountsByRoot.set(
        meta.rootId,
        (fileCountsByRoot.get(meta.rootId) || 0) + 1,
      );
      sizeByRoot.set(
        meta.rootId,
        (sizeByRoot.get(meta.rootId) || 0) + Number(file.size_bytes || 0),
      );

      if (meta.effectiveReporte) {
        reportFileCounts[meta.effectiveReporte] =
          (reportFileCounts[meta.effectiveReporte] || 0) + 1;
      } else {
        totalStandaloneFiles++;
      }
    }

    const childCountByParent = new Map<string, number>();
    for (const meta of metaById.values()) {
      if (meta.navigable && meta.folder.parent_id) {
        childCountByParent.set(
          meta.folder.parent_id,
          (childCountByParent.get(meta.folder.parent_id) || 0) + 1,
        );
      }
    }

    const standaloneRootFolders = sortClientFolders(
      Array.from(metaById.values())
        .filter(
          (m) =>
            m.navigable &&
            m.folder.parent_id === null &&
            m.folder.id_reporte === null,
        )
        .map((m) => ({
          ...m.folder,
          available_sede_ids: Array.from(sedesByRoot.get(m.folder.id) || []),
          file_count: fileCountsByRoot.get(m.folder.id) || 0,
          subfolder_count: childCountByParent.get(m.folder.id) || 0,
          total_size_bytes: sizeByRoot.get(m.folder.id) || 0,
        })),
    );

    const visibleSedes =
      scope.id_sede && scope.id_sede.length > 0
        ? sedesList.filter((s) => scope.id_sede!.includes(s.id))
        : sedesList;

    return {
      data: {
        reportFileCounts,
        standaloneRootFolders,
        totalStandaloneFiles,
        sedes: visibleSedes,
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

    const [{ data: allFolders, error: fErr }, { data: sedesData }, { data: allFiles }] =
      await Promise.all([
        supabase
          .from("st_carpetas")
          .select(
            "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, mes_servicio, visible_cliente, created_at, updated_at",
          )
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true),
        supabase
          .from("empresa_sedes")
          .select("id, nombre_sede")
          .eq("id_empresa", session.empresa_id)
          .eq("esta_activo", true),
        supabase
          .from("st_archivos")
          .select("carpeta_id, size_bytes")
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true)
          .is("deleted_at", null),
      ]);

    if (fErr) {
      return { data: null, error: fErr.message };
    }

    const sedeNameById = new Map(
      (sedesData || []).map((s) => [Number(s.id), s.nombre_sede || ""]),
    );

    const metaById = buildScopedFolderGraph(
      (allFolders || []) as StCarpetaRow[],
      scope,
      sedeNameById,
    );

    const navigableFolders = Array.from(metaById.values())
      .filter((m) => m.navigable)
      .map((m) => m.folder);

    let targetMeta: ResolvedFolderMeta | null = null;
    let subfolders: StCarpetaRow[] = [];
    let files: StArchivoRow[] = [];
    const breadcrumbs: { id: string; nombre: string }[] = [];

    if (params.folderId) {
      const found = metaById.get(params.folderId);
      if (!found || !found.navigable) {
        return { data: null, error: "Carpeta no encontrada o sin acceso" };
      }

      let curr: ResolvedFolderMeta | undefined = found;
      let depth = 0;
      while (curr && depth < 32) {
        breadcrumbs.unshift({ id: curr.folder.id, nombre: curr.folder.nombre });
        curr = curr.folder.parent_id
          ? metaById.get(curr.folder.parent_id)
          : undefined;
        depth++;
      }

      targetMeta = found;
      subfolders = navigableFolders.filter(
        (f) => f.parent_id === found.folder.id,
      );

      if (found.directlyAllowedFiles) {
        const { data: folderFiles, error: filesErr } = await supabase
          .from("st_archivos")
          .select(
            "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
          )
          .eq("carpeta_id", found.folder.id)
          .eq("id_empresa", session.empresa_id)
          .eq("visible_cliente", true)
          .is("deleted_at", null)
          .order("es_informe_principal", { ascending: false })
          .order("nombre", { ascending: true });

        if (filesErr) return { data: null, error: filesErr.message };
        files = (folderFiles || []) as StArchivoRow[];
      }
    } else if (params.reporteId) {
      const reportRoots = navigableFolders.filter(
        (f) => f.id_reporte === params.reporteId && f.parent_id === null,
      );

      if (reportRoots.length === 1) {
        const rootMeta = metaById.get(reportRoots[0].id)!;
        targetMeta = rootMeta;
        breadcrumbs.push({
          id: rootMeta.folder.id,
          nombre: rootMeta.folder.nombre,
        });
        subfolders = navigableFolders.filter(
          (f) => f.parent_id === rootMeta.folder.id,
        );

        if (rootMeta.directlyAllowedFiles) {
          const { data: folderFiles, error: filesErr } = await supabase
            .from("st_archivos")
            .select(
              "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
            )
            .eq("carpeta_id", rootMeta.folder.id)
            .eq("id_empresa", session.empresa_id)
            .eq("visible_cliente", true)
            .is("deleted_at", null)
            .order("es_informe_principal", { ascending: false })
            .order("nombre", { ascending: true });

          if (filesErr) return { data: null, error: filesErr.message };
          files = (folderFiles || []) as StArchivoRow[];
        }
      } else {
        subfolders = reportRoots;
      }
    } else {
      subfolders = navigableFolders.filter(
        (f) => f.parent_id === null && f.id_reporte === null,
      );
    }

    // Compute scoped recursive file counts & sedes per subfolder
    if (subfolders.length > 0) {
      const directFilesByFolder = new Map<
        string,
        { count: number; bytes: number }
      >();
      for (const af of allFiles || []) {
        const fm = metaById.get(af.carpeta_id);
        if (!fm || !fm.directlyAllowedFiles) continue;
        const prev = directFilesByFolder.get(af.carpeta_id) || {
          count: 0,
          bytes: 0,
        };
        prev.count += 1;
        prev.bytes += Number(af.size_bytes || 0);
        directFilesByFolder.set(af.carpeta_id, prev);
      }

      const childrenByParent = new Map<string, string[]>();
      for (const nf of navigableFolders) {
        if (nf.parent_id) {
          const arr = childrenByParent.get(nf.parent_id) || [];
          arr.push(nf.id);
          childrenByParent.set(nf.parent_id, arr);
        }
      }

      subfolders = sortClientFolders(
        subfolders.map((s) => {
          let totalCount = 0;
          let totalBytes = 0;
          const sedeIds = new Set<number>();
          const queue = [s.id];
          const seen = new Set<string>([s.id]);

          while (queue.length > 0) {
            const cid = queue.shift()!;
            const cm = metaById.get(cid);
            if (cm?.effectiveSede != null) {
              sedeIds.add(cm.effectiveSede);
            }
            const direct = directFilesByFolder.get(cid);
            if (direct) {
              totalCount += direct.count;
              totalBytes += direct.bytes;
            }
            for (const childId of childrenByParent.get(cid) || []) {
              if (!seen.has(childId)) {
                seen.add(childId);
                queue.push(childId);
              }
            }
          }

          return {
            ...s,
            available_sede_ids: Array.from(sedeIds),
            file_count: totalCount,
            subfolder_count: (childrenByParent.get(s.id) || []).length,
            total_size_bytes: totalBytes,
          };
        }),
      );
    }

    return {
      data: {
        currentFolder: targetMeta?.folder ?? null,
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
