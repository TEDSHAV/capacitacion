import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { createAdminClient } from "@/utils/supabase/server";
import { getClienteSession } from "@/app/actions/cliente-portal";
import { readStObjectBuffer } from "@/lib/st-documentos-server";
import { sanitizeStorageFilename } from "@/lib/st-documentos-utils";

export const dynamic = "force-dynamic";

const MAX_ZIP_BYTES = 200 * 1024 * 1024; // 200 MB safety guard

interface RouteParams {
  params: Promise<{ carpetaId: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  try {
    const session = await getClienteSession();
    if (!session) {
      return new NextResponse("No autorizado", { status: 401 });
    }

    const { carpetaId } = await params;
    const supabase = await createAdminClient();

    const { data: allFolders, error: fErr } = await supabase
      .from("st_carpetas")
      .select(
        "id, id_empresa, id_sede, id_ciudad, id_reporte, parent_id, nombre, visible_cliente",
      )
      .eq("id_empresa", session.empresa_id)
      .eq("visible_cliente", true);

    if (fErr || !allFolders) {
      return new NextResponse("Carpeta no encontrada", { status: 404 });
    }

    const folderById = new Map(allFolders.map((f) => [f.id, f]));
    const root = folderById.get(carpetaId);
    if (!root) {
      return new NextResponse("Carpeta no encontrada", { status: 404 });
    }

    // Helper to resolve inherited sede/ciudad and verify full visible chain
    const resolveEffectiveScope = (folderId: string) => {
      let curr = folderById.get(folderId);
      let effectiveSede: number | null = null;
      let effectiveCiudad: number | null = null;
      let depth = 0;
      while (curr && depth < 32) {
        if (effectiveSede == null && curr.id_sede != null) {
          effectiveSede = Number(curr.id_sede);
        }
        if (effectiveCiudad == null && curr.id_ciudad != null) {
          effectiveCiudad = Number(curr.id_ciudad);
        }
        if (curr.parent_id) {
          const next = folderById.get(curr.parent_id);
          if (!next) return { valid: false, effectiveSede: null, effectiveCiudad: null };
          curr = next;
        } else {
          curr = undefined;
        }
        depth++;
      }
      return { valid: true, effectiveSede, effectiveCiudad };
    };

    const isDirectlyAllowed = (folderId: string): boolean => {
      const info = resolveEffectiveScope(folderId);
      if (!info.valid) return false;
      if (session.id_sede && session.id_sede.length > 0) {
        return (
          info.effectiveSede != null &&
          session.id_sede.includes(info.effectiveSede)
        );
      }
      if (session.id_ciudad) {
        return (
          info.effectiveCiudad != null &&
          info.effectiveCiudad === session.id_ciudad
        );
      }
      return true;
    };

    // Collect subtree folder IDs and their relative paths, keeping ONLY folders whose files are allowed for this session's sede/ciudad
    const relPathByFolderId = new Map<string, string>();
    relPathByFolderId.set(root.id, "");
    const queue = [root.id];

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const currentPath = relPathByFolderId.get(currentId) || "";
      const children = allFolders.filter((f) => f.parent_id === currentId);
      for (const child of children) {
        const nextPath = currentPath ? `${currentPath}/${child.nombre}` : child.nombre;
        relPathByFolderId.set(child.id, nextPath);
        queue.push(child.id);
      }
    }

    const allowedFileFolderIds = Array.from(relPathByFolderId.keys()).filter((fid) =>
      isDirectlyAllowed(fid),
    );

    if (allowedFileFolderIds.length === 0) {
      return new NextResponse("No autorizado para esta sede", { status: 403 });
    }

    const { data: files, error: filesErr } = await supabase
      .from("st_archivos")
      .select("id, carpeta_id, nombre, size_bytes, b2_bucket, b2_key")
      .in("carpeta_id", allowedFileFolderIds)
      .eq("id_empresa", session.empresa_id)
      .eq("visible_cliente", true)
      .is("deleted_at", null);

    if (filesErr) {
      return new NextResponse("Error al listar archivos", { status: 500 });
    }

    const totalBytes = (files || []).reduce(
      (sum, f) => sum + Number(f.size_bytes || 0),
      0,
    );
    if (totalBytes > MAX_ZIP_BYTES) {
      return new NextResponse(
        "La carpeta supera el límite de 200 MB para descarga en ZIP. Descargue los archivos individualmente.",
        { status: 413 },
      );
    }

    const zip = new JSZip();

    if (root.id_reporte && isDirectlyAllowed(root.id)) {
      const { data: report } = await supabase
        .from("st_portal_cliente_reportes")
        .select("titulo, codigo_evaluacion, pdf_bucket, pdf_b2_key")
        .eq("id", root.id_reporte)
        .eq("id_empresa", session.empresa_id)
        .eq("visible_cliente", true)
        .maybeSingle();

      if (report?.pdf_b2_key) {
        const alreadyIncluded = (files || []).some(
          (f) => f.b2_key === report.pdf_b2_key,
        );
        if (!alreadyIncluded) {
          try {
            const pdfBuf = await readStObjectBuffer(
              report.pdf_bucket,
              report.pdf_b2_key,
            );
            const pdfName =
              sanitizeStorageFilename(
                report.titulo || report.codigo_evaluacion || "Informe_Tecnico",
              ) + ".pdf";
            zip.file(pdfName, pdfBuf);
          } catch (e) {
            console.warn("[st/carpetas/zip] Could not attach main report PDF:", e);
          }
        }
      }
    }

    for (const file of files || []) {
      const folderRel = relPathByFolderId.get(file.carpeta_id) || "";
      const entryPath = folderRel ? `${folderRel}/${file.nombre}` : file.nombre;
      try {
        const buf = await readStObjectBuffer(file.b2_bucket, file.b2_key);
        zip.file(entryPath, buf);
      } catch (e) {
        console.warn(`[st/carpetas/zip] Skipped missing object ${file.b2_key}:`, e);
      }
    }

    const zipBuffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 5 },
    });

    const safeZipName = sanitizeStorageFilename(root.nombre || "Documentos_ST") + ".zip";

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeZipName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("[portal/cliente/servicios-tecnicos/carpetas/zip] Error:", err);
    return new NextResponse("Error al generar el archivo ZIP", { status: 500 });
  }
}
