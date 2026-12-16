import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/server";
import { getClienteSession } from "@/app/actions/cliente-portal";
import { getStPresignedDownloadUrl } from "@/lib/st-documentos-server";
import { isInlinePreviewable } from "@/lib/st-documentos-utils";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ archivoId: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const session = await getClienteSession();
    if (!session) {
      return new NextResponse("No autorizado", { status: 401 });
    }

    const { archivoId } = await params;
    const supabase = await createAdminClient();

    const { data: file, error } = await supabase
      .from("st_archivos")
      .select(
        "id, carpeta_id, id_empresa, nombre, mime_type, b2_bucket, b2_key, visible_cliente, deleted_at",
      )
      .eq("id", archivoId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !file) {
      return new NextResponse("Archivo no encontrado", { status: 404 });
    }

    if (Number(file.id_empresa) !== session.empresa_id || !file.visible_cliente) {
      return new NextResponse("No autorizado", { status: 403 });
    }

    // Walk folder ancestor chain to verify visibility and resolve inherited sede/ciudad
    const { data: companyFolders } = await supabase
      .from("st_carpetas")
      .select("id, parent_id, id_empresa, id_sede, id_ciudad, visible_cliente")
      .eq("id_empresa", session.empresa_id);

    const folderById = new Map((companyFolders || []).map((f) => [f.id, f]));
    let curr = folderById.get(file.carpeta_id);
    if (!curr) {
      return new NextResponse("No autorizado", { status: 403 });
    }

    let effectiveSede: number | null = null;
    let effectiveCiudad: number | null = null;
    let depth = 0;

    while (curr && depth < 32) {
      if (!curr.visible_cliente || Number(curr.id_empresa) !== session.empresa_id) {
        return new NextResponse("No autorizado", { status: 403 });
      }
      if (effectiveSede == null && curr.id_sede != null) {
        effectiveSede = Number(curr.id_sede);
      }
      if (effectiveCiudad == null && curr.id_ciudad != null) {
        effectiveCiudad = Number(curr.id_ciudad);
      }
      if (curr.parent_id) {
        const next = folderById.get(curr.parent_id);
        if (!next) return new NextResponse("No autorizado", { status: 403 });
        curr = next;
      } else {
        curr = undefined;
      }
      depth++;
    }

    if (session.id_sede && session.id_sede.length > 0) {
      if (effectiveSede == null || !session.id_sede.includes(effectiveSede)) {
        return new NextResponse("No autorizado para esta sede", { status: 403 });
      }
    } else if (session.id_ciudad) {
      if (effectiveCiudad == null || effectiveCiudad !== session.id_ciudad) {
        return new NextResponse("No autorizado para esta ciudad", { status: 403 });
      }
    }

    const wantDownload = req.nextUrl.searchParams.get("download") === "true";
    const inline = !wantDownload && isInlinePreviewable(file.mime_type, file.nombre);

    const signedUrl = await getStPresignedDownloadUrl({
      bucket: file.b2_bucket,
      key: file.b2_key,
      filename: file.nombre,
      mimeType: file.mime_type,
      inline,
    });

    return NextResponse.redirect(signedUrl, { status: 302 });
  } catch (err) {
    console.error("[portal/cliente/servicios-tecnicos/archivos] Error:", err);
    return new NextResponse("Error al obtener el archivo", { status: 500 });
  }
}
