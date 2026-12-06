import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { createAdminClient } from "@/utils/supabase/server";
import { getClienteSession } from "@/app/actions/cliente-portal";
import { getStB2Storage, ST_STORAGE_BUCKET } from "@/lib/b2-storage-client";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const session = await getClienteSession();
    if (!session) {
      return new NextResponse("No autorizado", { status: 401 });
    }

    const { id } = await params;
    const supabase = await createAdminClient();

    const { data: row, error } = await supabase
      .from("st_portal_cliente_reportes")
      .select(
        "id, id_empresa, id_sede, id_ciudad, visible_cliente, titulo, codigo_evaluacion, pdf_bucket, pdf_b2_key",
      )
      .eq("id", id)
      .maybeSingle();

    if (error || !row) {
      return new NextResponse("Informe no encontrado", { status: 404 });
    }

    // Strict tenant, visibility, and sede/city authorization checks
    if (Number(row.id_empresa) !== session.empresa_id || !row.visible_cliente) {
      return new NextResponse("No autorizado", { status: 403 });
    }

    if (session.id_sede && session.id_sede.length > 0) {
      if (row.id_sede == null || !session.id_sede.includes(Number(row.id_sede))) {
        return new NextResponse("No autorizado para esta sede", { status: 403 });
      }
    } else if (session.id_ciudad) {
      if (row.id_ciudad == null || Number(row.id_ciudad) !== session.id_ciudad) {
        return new NextResponse("No autorizado para esta ciudad", { status: 403 });
      }
    }

    if (!row.pdf_b2_key) {
      return new NextResponse("Archivo PDF no disponible", { status: 404 });
    }

    const stClient = getStB2Storage();
    const command = new GetObjectCommand({
      Bucket: row.pdf_bucket || ST_STORAGE_BUCKET,
      Key: row.pdf_b2_key,
    });

    const b2Res = await stClient.send(command);
    if (!b2Res.Body) {
      return new NextResponse("Archivo PDF no encontrado", { status: 404 });
    }

    const chunks: Uint8Array[] = [];
    for await (const chunk of b2Res.Body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);

    const isDownload = req.nextUrl.searchParams.get("download") === "true";
    const safeName = (row.titulo || row.codigo_evaluacion || "Informe_Servicios_Tecnicos")
      .replace(/[^a-zA-Z0-9_\-\. ]/g, "_")
      .slice(0, 80);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${isDownload ? "attachment" : "inline"}; filename="${safeName}.pdf"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    console.error("[portal/cliente/servicios-tecnicos/pdf] Error:", err);
    return new NextResponse("Error al obtener el informe PDF", { status: 500 });
  }
}
