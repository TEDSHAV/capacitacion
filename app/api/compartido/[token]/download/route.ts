import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { createAdminClient } from "@/utils/supabase/server";
import { isShareTokenUnlocked } from "@/lib/st-share-auth";
import {
  getStPresignedDownloadUrl,
  readStObjectBuffer,
} from "@/lib/st-documentos-server";
import {
  isInlinePreviewable,
  sanitizeStorageFilename,
} from "@/lib/st-documentos-utils";

export const dynamic = "force-dynamic";

const MAX_ZIP_BYTES = 200 * 1024 * 1024;

interface RouteParams {
  params: Promise<{ token: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const supabase = await createAdminClient();

    const { data: link } = await supabase
      .from("st_share_links")
      .select(
        "id, token, carpeta_id, archivo_id, id_empresa, password_hash, expires_at, revoked_at, download_count",
      )
      .eq("token", token)
      .maybeSingle();

    if (!link || link.revoked_at) {
      return new NextResponse("Enlace no disponible", { status: 404 });
    }
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
      return new NextResponse("Enlace expirado", { status: 410 });
    }
    if (link.password_hash) {
      const unlocked = await isShareTokenUnlocked(token);
      if (!unlocked) {
        return new NextResponse("Clave requerida", { status: 401 });
      }
    }

    const isZip = req.nextUrl.searchParams.get("zip") === "true";
    const archivoId = req.nextUrl.searchParams.get("archivoId");
    const wantDownload = req.nextUrl.searchParams.get("download") === "true";

    // Helper to record access/download non-blockingly
    const touchDownloadCount = async () => {
      await supabase
        .from("st_share_links")
        .update({
          download_count: (link.download_count || 0) + 1,
          last_accessed_at: new Date().toISOString(),
        })
        .eq("id", link.id);
    };

    // Build allowed folder subtree if this is a folder share
    let allowedFolderIds: Set<string> | null = null;
    let foldersList: { id: string; parent_id: string | null; nombre: string }[] = [];
    if (link.carpeta_id) {
      const { data: allFolders } = await supabase
        .from("st_carpetas")
        .select("id, parent_id, nombre")
        .eq("id_empresa", link.id_empresa);
      foldersList = allFolders || [];

      allowedFolderIds = new Set<string>([link.carpeta_id]);
      const queue = [link.carpeta_id];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const f of foldersList) {
          if (f.parent_id === curr && !allowedFolderIds.has(f.id)) {
            allowedFolderIds.add(f.id);
            queue.push(f.id);
          }
        }
      }
    }

    if (isZip && link.carpeta_id && allowedFolderIds) {
      const requestedFolderId =
        req.nextUrl.searchParams.get("folderId") || link.carpeta_id;
      if (!allowedFolderIds.has(requestedFolderId)) {
        return new NextResponse("Carpeta fuera del alcance", { status: 403 });
      }

      const rootFolder = foldersList.find((f) => f.id === requestedFolderId);
      if (!rootFolder) {
        return new NextResponse("Carpeta no encontrada", { status: 404 });
      }

      const relPath = new Map<string, string>([[rootFolder.id, ""]]);
      const q = [rootFolder.id];
      while (q.length > 0) {
        const cid = q.shift()!;
        const cpath = relPath.get(cid) || "";
        for (const child of foldersList.filter((f) => f.parent_id === cid)) {
          relPath.set(child.id, cpath ? `${cpath}/${child.nombre}` : child.nombre);
          q.push(child.id);
        }
      }

      const { data: files } = await supabase
        .from("st_archivos")
        .select("id, carpeta_id, nombre, size_bytes, b2_bucket, b2_key")
        .in("carpeta_id", Array.from(relPath.keys()))
        .is("deleted_at", null);

      const totalBytes = (files || []).reduce(
        (sum, f) => sum + Number(f.size_bytes || 0),
        0,
      );
      if (totalBytes > MAX_ZIP_BYTES) {
        return new NextResponse(
          "La carpeta supera el límite de 200 MB para descarga en ZIP.",
          { status: 413 },
        );
      }

      const zip = new JSZip();
      for (const file of files || []) {
        const folderRel = relPath.get(file.carpeta_id) || "";
        const entryPath = folderRel ? `${folderRel}/${file.nombre}` : file.nombre;
        try {
          const buf = await readStObjectBuffer(file.b2_bucket, file.b2_key);
          zip.file(entryPath, buf);
        } catch (e) {
          console.warn(`[compartido/zip] Skipped ${file.b2_key}:`, e);
        }
      }

      const zipBuf = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 5 },
      });
      await touchDownloadCount();

      const safeZip = sanitizeStorageFilename(rootFolder.nombre) + ".zip";
      return new NextResponse(new Uint8Array(zipBuf), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${safeZip}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    // Individual file download / inline preview
    const targetFileId = link.archivo_id || archivoId;
    if (!targetFileId) {
      return new NextResponse("Archivo requerido", { status: 400 });
    }

    const { data: file } = await supabase
      .from("st_archivos")
      .select("id, carpeta_id, id_empresa, nombre, mime_type, b2_bucket, b2_key")
      .eq("id", targetFileId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!file || Number(file.id_empresa) !== Number(link.id_empresa)) {
      return new NextResponse("Archivo no encontrado", { status: 404 });
    }

    if (link.archivo_id && file.id !== link.archivo_id) {
      return new NextResponse("Archivo fuera del alcance", { status: 403 });
    }
    if (allowedFolderIds && !allowedFolderIds.has(file.carpeta_id)) {
      return new NextResponse("Archivo fuera del alcance", { status: 403 });
    }

    const inline = !wantDownload && isInlinePreviewable(file.mime_type, file.nombre);
    const signedUrl = await getStPresignedDownloadUrl({
      bucket: file.b2_bucket,
      key: file.b2_key,
      filename: file.nombre,
      mimeType: file.mime_type,
      inline,
    });

    if (wantDownload) {
      await touchDownloadCount();
    }

    return NextResponse.redirect(signedUrl, { status: 302 });
  } catch (err) {
    console.error("[api/compartido/[token]/download] Error:", err);
    return new NextResponse("Error al descargar", { status: 500 });
  }
}
