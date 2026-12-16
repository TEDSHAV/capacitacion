"use server";

import bcrypt from "bcryptjs";
import { createAdminClient, createClient } from "@/utils/supabase/server";
import { generateShareToken } from "@/lib/st-documentos-server";
import type { StArchivoRow, StCarpetaRow, StShareLinkRow } from "@/types";

async function requireStaffUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("No autorizado");
  }
  return user;
}

export interface StStorageSummary {
  totalFiles: number;
  logicalBytes: number;
  uniqueB2Bytes: number;
  savedBytes: number;
}

export interface StAdminEmpresaOption {
  id: number;
  razon_social: string;
  rif: string | null;
}

export interface StAdminReporteOption {
  id: string;
  titulo: string;
  modulo: string;
  osi: string;
  codigo_evaluacion: string;
  fecha_medicion: string | null;
}

export async function getAdminStInitData(): Promise<{
  empresas: StAdminEmpresaOption[];
  storageSummary: StStorageSummary;
  error?: string;
}> {
  try {
    await requireStaffUser();
    const supabase = await createAdminClient();

    const [{ data: empresas }, { data: files }] = await Promise.all([
      supabase
        .from("empresas")
        .select("id, razon_social, rif")
        .eq("es_cliente", true)
        .order("razon_social", { ascending: true })
        .limit(1000),
      supabase
        .from("st_archivos")
        .select("size_bytes, b2_key")
        .is("deleted_at", null),
    ]);

    let logicalBytes = 0;
    const uniqueKeySize = new Map<string, number>();
    for (const f of files || []) {
      const sz = Number(f.size_bytes || 0);
      logicalBytes += sz;
      if (f.b2_key && !uniqueKeySize.has(f.b2_key)) {
        uniqueKeySize.set(f.b2_key, sz);
      }
    }
    let uniqueB2Bytes = 0;
    for (const sz of uniqueKeySize.values()) {
      uniqueB2Bytes += sz;
    }

    return {
      empresas: (empresas || []) as StAdminEmpresaOption[],
      storageSummary: {
        totalFiles: (files || []).length,
        logicalBytes,
        uniqueB2Bytes,
        savedBytes: Math.max(0, logicalBytes - uniqueB2Bytes),
      },
    };
  } catch (err) {
    console.error("[getAdminStInitData] Error:", err);
    return {
      empresas: [],
      storageSummary: {
        totalFiles: 0,
        logicalBytes: 0,
        uniqueB2Bytes: 0,
        savedBytes: 0,
      },
      error: err instanceof Error ? err.message : "Error cargando datos",
    };
  }
}

export async function getAdminStEmpresaContents(params: {
  empresaId: number;
  folderId?: string | null;
}): Promise<{
  currentFolder: StCarpetaRow | null;
  breadcrumbs: { id: string; nombre: string }[];
  subfolders: StCarpetaRow[];
  files: StArchivoRow[];
  reportes: StAdminReporteOption[];
  shareLinks: StShareLinkRow[];
  error?: string;
}> {
  try {
    await requireStaffUser();
    const supabase = await createAdminClient();

    const [{ data: allFolders }, { data: reportes }, { data: links }] =
      await Promise.all([
        supabase
          .from("st_carpetas")
          .select(
            "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, visible_cliente, created_at, updated_at",
          )
          .eq("id_empresa", params.empresaId)
          .order("nombre", { ascending: true }),
        supabase
          .from("st_portal_cliente_reportes")
          .select("id, titulo, modulo, osi, codigo_evaluacion, fecha_medicion")
          .eq("id_empresa", params.empresaId)
          .order("fecha_medicion", { ascending: false, nullsFirst: false })
          .limit(200),
        supabase
          .from("st_share_links")
          .select(
            "id, token, carpeta_id, archivo_id, id_empresa, titulo, password_hash, expires_at, revoked_at, download_count, last_accessed_at, created_at",
          )
          .eq("id_empresa", params.empresaId)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);

    const folders = (allFolders || []) as StCarpetaRow[];
    const folderById = new Map(folders.map((f) => [f.id, f]));

    let currentFolder: StCarpetaRow | null = null;
    const breadcrumbs: { id: string; nombre: string }[] = [];

    if (params.folderId) {
      currentFolder = folderById.get(params.folderId) || null;
      let curr: StCarpetaRow | undefined = currentFolder || undefined;
      let depth = 0;
      while (curr && depth < 32) {
        breadcrumbs.unshift({ id: curr.id, nombre: curr.nombre });
        curr = curr.parent_id ? folderById.get(curr.parent_id) : undefined;
        depth++;
      }
    }

    const subfolders = folders.filter(
      (f) => (f.parent_id || null) === (currentFolder?.id || null),
    );

    const { data: activeFiles } = currentFolder
      ? await supabase
          .from("st_archivos")
          .select(
            "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
          )
          .eq("carpeta_id", currentFolder.id)
          .is("deleted_at", null)
          .order("es_informe_principal", { ascending: false })
          .order("nombre", { ascending: true })
      : { data: [] };

    // Attach direct counts for subfolders
    if (subfolders.length > 0) {
      const subIds = subfolders.map((s) => s.id);
      const { data: subFiles } = await supabase
        .from("st_archivos")
        .select("carpeta_id, size_bytes")
        .in("carpeta_id", subIds)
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

      for (const s of subfolders) {
        s.file_count = countMap.get(s.id) || 0;
        s.subfolder_count = folders.filter((f) => f.parent_id === s.id).length;
        s.total_size_bytes = sizeMap.get(s.id) || 0;
      }
    }

    // Resolve share link target names
    const fileLinkIds = (links || [])
      .map((l) => l.archivo_id)
      .filter((id): id is string => Boolean(id));
    const fileNameMap = new Map<string, string>();
    if (fileLinkIds.length > 0) {
      const { data: linkFiles } = await supabase
        .from("st_archivos")
        .select("id, nombre")
        .in("id", fileLinkIds);
      for (const lf of linkFiles || []) {
        fileNameMap.set(lf.id, lf.nombre);
      }
    }

    const shareLinks: StShareLinkRow[] = (links || []).map((l) => ({
      id: l.id,
      token: l.token,
      carpeta_id: l.carpeta_id,
      archivo_id: l.archivo_id,
      id_empresa: l.id_empresa,
      titulo: l.titulo,
      has_password: Boolean(l.password_hash),
      expires_at: l.expires_at,
      revoked_at: l.revoked_at,
      download_count: l.download_count,
      last_accessed_at: l.last_accessed_at,
      created_at: l.created_at,
      target_type: l.carpeta_id ? "carpeta" : "archivo",
      target_name: l.carpeta_id
        ? folderById.get(l.carpeta_id)?.nombre || "Carpeta"
        : l.archivo_id
          ? fileNameMap.get(l.archivo_id) || "Archivo"
          : "Elemento",
    }));

    return {
      currentFolder,
      breadcrumbs,
      subfolders,
      files: (activeFiles || []) as StArchivoRow[],
      reportes: (reportes || []) as StAdminReporteOption[],
      shareLinks,
    };
  } catch (err) {
    console.error("[getAdminStEmpresaContents] Error:", err);
    return {
      currentFolder: null,
      breadcrumbs: [],
      subfolders: [],
      files: [],
      reportes: [],
      shareLinks: [],
      error: err instanceof Error ? err.message : "Error cargando carpeta",
    };
  }
}

export async function createAdminStFolder(params: {
  empresaId: number;
  parentId?: string | null;
  idReporte?: string | null;
  idSede?: number | null;
  nombre: string;
  modulo?: string | null;
  osi?: string | null;
  visibleCliente?: boolean;
}): Promise<{ folder?: StCarpetaRow; error?: string }> {
  try {
    const user = await requireStaffUser();
    const cleanName = params.nombre.trim();
    if (!cleanName) {
      return { error: "El nombre de la carpeta es obligatorio" };
    }

    const supabase = await createAdminClient();

    // Check if an identical sibling already exists (idempotent for folder uploads)
    let findQuery = supabase
      .from("st_carpetas")
      .select(
        "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, visible_cliente, created_at, updated_at",
      )
      .eq("id_empresa", params.empresaId)
      .ilike("nombre", cleanName);

    if (params.parentId) {
      findQuery = findQuery.eq("parent_id", params.parentId);
    } else {
      findQuery = findQuery.is("parent_id", null);
      if (params.idReporte) {
        findQuery = findQuery.eq("id_reporte", params.idReporte);
      } else {
        findQuery = findQuery.is("id_reporte", null);
      }
    }

    const { data: existing } = await findQuery.maybeSingle();
    if (existing) {
      return { folder: existing as StCarpetaRow };
    }

    const { data: created, error } = await supabase
      .from("st_carpetas")
      .insert({
        id_empresa: params.empresaId,
        parent_id: params.parentId || null,
        id_reporte: params.parentId ? null : params.idReporte || null,
        id_sede: params.idSede ?? null,
        nombre: cleanName,
        modulo: params.modulo || null,
        osi: params.osi?.trim() || null,
        visible_cliente: params.visibleCliente ?? true,
        created_by: user.id,
      })
      .select(
        "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, modulo, osi, visible_cliente, created_at, updated_at",
      )
      .single();

    if (error) {
      return { error: error.message };
    }

    return { folder: created as StCarpetaRow };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Error creando carpeta",
    };
  }
}

export async function toggleAdminStFolderVisibility(
  folderId: string,
  visible: boolean,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireStaffUser();
    const supabase = await createAdminClient();
    const { error } = await supabase
      .from("st_carpetas")
      .update({ visible_cliente: visible })
      .eq("id", folderId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error actualizando visibilidad",
    };
  }
}

export async function softDeleteAdminStFile(
  fileId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireStaffUser();
    const supabase = await createAdminClient();
    const { error } = await supabase
      .from("st_archivos")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", fileId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error eliminando archivo",
    };
  }
}

export async function createAdminStShareLink(params: {
  empresaId: number;
  carpetaId?: string | null;
  archivoId?: string | null;
  titulo?: string | null;
  expiresAt?: string | null;
  password?: string | null;
}): Promise<{ link?: StShareLinkRow; error?: string }> {
  try {
    const user = await requireStaffUser();
    if ((!params.carpetaId && !params.archivoId) || (params.carpetaId && params.archivoId)) {
      return { error: "Debe seleccionar una carpeta o un archivo" };
    }

    const token = generateShareToken();
    const passwordHash =
      params.password && params.password.trim().length > 0
        ? await bcrypt.hash(params.password.trim(), 10)
        : null;

    const supabase = await createAdminClient();
    const { data, error } = await supabase
      .from("st_share_links")
      .insert({
        token,
        id_empresa: params.empresaId,
        carpeta_id: params.carpetaId || null,
        archivo_id: params.archivoId || null,
        titulo: params.titulo?.trim() || null,
        password_hash: passwordHash,
        expires_at: params.expiresAt ? new Date(params.expiresAt).toISOString() : null,
        created_by: user.id,
      })
      .select(
        "id, token, carpeta_id, archivo_id, id_empresa, titulo, password_hash, expires_at, revoked_at, download_count, last_accessed_at, created_at",
      )
      .single();

    if (error) return { error: error.message };

    return {
      link: {
        id: data.id,
        token: data.token,
        carpeta_id: data.carpeta_id,
        archivo_id: data.archivo_id,
        id_empresa: data.id_empresa,
        titulo: data.titulo,
        has_password: Boolean(data.password_hash),
        expires_at: data.expires_at,
        revoked_at: data.revoked_at,
        download_count: data.download_count,
        last_accessed_at: data.last_accessed_at,
        created_at: data.created_at,
      },
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Error creando enlace compartido",
    };
  }
}

export async function revokeAdminStShareLink(
  linkId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireStaffUser();
    const supabase = await createAdminClient();
    const { error } = await supabase
      .from("st_share_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", linkId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error revocando enlace",
    };
  }
}
