import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/utils/supabase/server";
import {
  buildStContentAddressedKey,
  computeSha256,
  optimizeStImageIfApplicable,
  uploadStBufferToB2,
} from "@/lib/st-documentos-server";
import { inferMimeType } from "@/lib/st-documentos-utils";
import { ST_STORAGE_BUCKET } from "@/lib/b2-storage-client";

export const dynamic = "force-dynamic";

async function ensureFolderPath(params: {
  supabase: Awaited<ReturnType<typeof createAdminClient>>;
  empresaId: number;
  baseParentId: string | null;
  idReporte: string | null;
  osi: string | null;
  modulo: string | null;
  relativeDirSegments: string[];
  userId: string;
}): Promise<string> {
  let currentParentId = params.baseParentId;

  for (let i = 0; i < params.relativeDirSegments.length; i++) {
    const seg = params.relativeDirSegments[i].trim();
    if (!seg) continue;

    let findQuery = params.supabase
      .from("st_carpetas")
      .select("id")
      .eq("id_empresa", params.empresaId)
      .ilike("nombre", seg);

    if (currentParentId) {
      findQuery = findQuery.eq("parent_id", currentParentId);
    } else {
      findQuery = findQuery.is("parent_id", null);
      if (i === 0 && params.idReporte) {
        findQuery = findQuery.eq("id_reporte", params.idReporte);
      } else {
        findQuery = findQuery.is("id_reporte", null);
      }
    }

    const { data: existing } = await findQuery.maybeSingle();
    if (existing?.id) {
      currentParentId = existing.id;
      continue;
    }

    const { data: created, error } = await params.supabase
      .from("st_carpetas")
      .insert({
        id_empresa: params.empresaId,
        parent_id: currentParentId,
        id_reporte: !currentParentId && i === 0 ? params.idReporte : null,
        nombre: seg,
        osi: !currentParentId && i === 0 ? params.osi : null,
        modulo: !currentParentId && i === 0 ? params.modulo : null,
        visible_cliente: true,
        created_by: params.userId,
      })
      .select("id")
      .single();

    if (error || !created) {
      // Handle race condition during parallel folder uploads
      const { data: retry } = await findQuery.maybeSingle();
      if (retry?.id) {
        currentParentId = retry.id;
        continue;
      }
      throw new Error(error?.message || `No se pudo crear la carpeta "${seg}"`);
    }

    currentParentId = created.id;
  }

  if (!currentParentId) {
    throw new Error("Debe seleccionar o crear una carpeta de destino");
  }

  return currentParentId;
}

export async function POST(req: NextRequest) {
  try {
    const authClient = await createClient();
    const {
      data: { user },
    } = await authClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const empresaId = Number(formData.get("empresaId"));
    const baseParentId = (formData.get("carpetaId") as string | null) || null;
    const relativePath = (formData.get("relativePath") as string | null) || "";
    const idReporte = (formData.get("idReporte") as string | null) || null;
    const osi = (formData.get("osi") as string | null) || null;
    const modulo = (formData.get("modulo") as string | null) || null;
    const visibleCliente = formData.get("visibleCliente") !== "false";

    if (!(file instanceof File) || !Number.isFinite(empresaId) || empresaId <= 0) {
      return NextResponse.json(
        { error: "Archivo o empresa inválidos" },
        { status: 400 },
      );
    }

    const supabase = await createAdminClient();

    // Parse relative path (e.g. "OSI-2026-0142/Anexos/tabla.xlsx") to recreate nested subfolders
    const normalizedPath = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    const parts = normalizedPath ? normalizedPath.split("/").filter(Boolean) : [];
    const filename = parts.length > 0 ? parts[parts.length - 1] : file.name;
    const dirSegments = parts.length > 1 ? parts.slice(0, -1) : [];

    const targetCarpetaId =
      dirSegments.length > 0
        ? await ensureFolderPath({
            supabase,
            empresaId,
            baseParentId,
            idReporte,
            osi,
            modulo,
            relativeDirSegments: dirSegments,
            userId: user.id,
          })
        : baseParentId;

    if (!targetCarpetaId) {
      return NextResponse.json(
        { error: "Seleccione una carpeta destino o suba una carpeta completa" },
        { status: 400 },
      );
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const initialMime = inferMimeType(filename, file.type);

    // Optimize large images with sharp before hashing/storing
    const optimized = await optimizeStImageIfApplicable(
      rawBuffer,
      initialMime,
      filename,
    );
    const sha256 = computeSha256(optimized.buffer);

    // Content-addressed deduplication: reuse existing B2 object if identical SHA-256 already exists
    const { data: existingBlob } = await supabase
      .from("st_archivos")
      .select("b2_bucket, b2_key")
      .eq("sha256", sha256)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    let b2Bucket = ST_STORAGE_BUCKET;
    let b2Key: string;
    let deduplicated = false;

    if (existingBlob?.b2_key) {
      b2Bucket = existingBlob.b2_bucket || ST_STORAGE_BUCKET;
      b2Key = existingBlob.b2_key;
      deduplicated = true;
    } else {
      b2Key = buildStContentAddressedKey(sha256, filename);
      const uploaded = await uploadStBufferToB2({
        buffer: optimized.buffer,
        key: b2Key,
        contentType: optimized.mimeType,
        bucket: b2Bucket,
      });
      b2Bucket = uploaded.bucket;
      b2Key = uploaded.key;
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("st_archivos")
      .insert({
        carpeta_id: targetCarpetaId,
        id_empresa: empresaId,
        nombre: filename,
        mime_type: optimized.mimeType,
        size_bytes: optimized.buffer.length,
        sha256,
        b2_bucket: b2Bucket,
        b2_key: b2Key,
        es_informe_principal: false,
        visible_cliente: visibleCliente,
        created_by: user.id,
      })
      .select(
        "id, carpeta_id, id_empresa, nombre, mime_type, size_bytes, sha256, es_informe_principal, visible_cliente, created_at, updated_at",
      )
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      file: inserted,
      deduplicated,
      imageOptimized: optimized.optimized,
      originalBytes: rawBuffer.length,
      storedBytes: optimized.buffer.length,
    });
  } catch (err) {
    console.error("[api/st-documentos/upload] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error subiendo archivo" },
      { status: 500 },
    );
  }
}
