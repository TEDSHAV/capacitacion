import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/utils/supabase/server";
import {
  buildStDirectUploadKey,
  getStPresignedUploadUrl,
} from "@/lib/st-documentos-server";
import { inferMimeType } from "@/lib/st-documentos-utils";
import { ST_STORAGE_BUCKET } from "@/lib/b2-storage-client";

export const dynamic = "force-dynamic";

/**
 * Direct-to-B2 presigned upload flow for large files (> 20 MB) so uploads
 * bypass Next.js server body limits.
 *
 * POST { action: "presign", empresaId, filename, mimeType } -> { url, bucket, key }
 * POST { action: "confirm", empresaId, carpetaId, filename, mimeType, sizeBytes, bucket, key } -> { file }
 */
export async function POST(req: NextRequest) {
  try {
    const authClient = await createClient();
    const {
      data: { user },
    } = await authClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await req.json();
    const action = body?.action as string;

    if (action === "presign") {
      const empresaId = Number(body.empresaId);
      const filename = String(body.filename || "").trim();
      if (!Number.isFinite(empresaId) || empresaId <= 0 || !filename) {
        return NextResponse.json({ error: "Parámetros inválidos" }, { status: 400 });
      }

      const contentType = inferMimeType(filename, body.mimeType);
      const key = buildStDirectUploadKey(empresaId, filename);
      const presigned = await getStPresignedUploadUrl({
        key,
        contentType,
        bucket: ST_STORAGE_BUCKET,
      });

      return NextResponse.json({
        url: presigned.url,
        bucket: presigned.bucket,
        key: presigned.key,
        contentType,
      });
    }

    if (action === "confirm") {
      const empresaId = Number(body.empresaId);
      const carpetaId = String(body.carpetaId || "");
      const filename = String(body.filename || "").trim();
      const sizeBytes = Number(body.sizeBytes || 0);
      const bucket = String(body.bucket || ST_STORAGE_BUCKET);
      const key = String(body.key || "");

      if (!empresaId || !carpetaId || !filename || !key) {
        return NextResponse.json({ error: "Parámetros incompletos" }, { status: 400 });
      }

      const contentType = inferMimeType(filename, body.mimeType);
      const supabase = await createAdminClient();
      const { data: inserted, error } = await supabase
        .from("st_archivos")
        .insert({
          carpeta_id: carpetaId,
          id_empresa: empresaId,
          nombre: filename,
          mime_type: contentType,
          size_bytes: Math.max(0, sizeBytes),
          sha256: null,
          b2_bucket: bucket,
          b2_key: key,
          es_informe_principal: false,
          visible_cliente: body.visibleCliente !== false,
          created_by: user.id,
        })
        .select(
          "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
        )
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({ file: inserted });
    }

    return NextResponse.json({ error: "Acción no soportada" }, { status: 400 });
  } catch (err) {
    console.error("[api/st-documentos/presign] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error generando URL" },
      { status: 500 },
    );
  }
}
