import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createAdminClient } from "@/utils/supabase/server";
import {
  getShareCookieName,
  isShareTokenUnlocked,
  signShareUnlockCookie,
} from "@/lib/st-share-auth";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ token: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const supabase = await createAdminClient();

    const { data: link, error } = await supabase
      .from("st_share_links")
      .select(
        "id, token, carpeta_id, archivo_id, id_empresa, titulo, password_hash, expires_at, revoked_at, download_count, created_at",
      )
      .eq("token", token)
      .maybeSingle();

    if (error || !link) {
      return NextResponse.json({ status: "not_found" }, { status: 404 });
    }

    if (link.revoked_at) {
      return NextResponse.json({ status: "revoked" }, { status: 410 });
    }

    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ status: "expired" }, { status: 410 });
    }

    const { data: empresa } = await supabase
      .from("empresas")
      .select("razon_social")
      .eq("id", link.id_empresa)
      .maybeSingle();

    if (link.password_hash) {
      const unlocked = await isShareTokenUnlocked(token);
      if (!unlocked) {
        return NextResponse.json({
          status: "password_required",
          titulo: link.titulo || "Documentos Compartidos",
          empresaNombre: empresa?.razon_social || null,
          expiresAt: link.expires_at,
        });
      }
    }

    // Single file share link
    if (link.archivo_id) {
      const { data: file } = await supabase
        .from("st_archivos")
        .select(
          "id, carpeta_id, nombre, mime_type, size_bytes, created_at",
        )
        .eq("id", link.archivo_id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!file) {
        return NextResponse.json({ status: "not_found" }, { status: 404 });
      }

      return NextResponse.json({
        status: "ok",
        type: "archivo",
        titulo: link.titulo || file.nombre,
        empresaNombre: empresa?.razon_social || null,
        expiresAt: link.expires_at,
        breadcrumbs: [],
        subfolders: [],
        files: [file],
      });
    }

    // Folder share link (supports navigating subfolders inside the shared root)
    const { data: allFolders } = await supabase
      .from("st_carpetas")
      .select("id, parent_id, nombre, osi, modulo, created_at")
      .eq("id_empresa", link.id_empresa)
      .order("nombre", { ascending: true });

    const folders = allFolders || [];
    const folderById = new Map(folders.map((f) => [f.id, f]));
    const rootFolder = link.carpeta_id ? folderById.get(link.carpeta_id) : null;

    if (!rootFolder) {
      return NextResponse.json({ status: "not_found" }, { status: 404 });
    }

    // Build set of allowed folder IDs in the shared subtree
    const allowedSubtree = new Set<string>([rootFolder.id]);
    const queue = [rootFolder.id];
    while (queue.length > 0) {
      const currId = queue.shift()!;
      for (const f of folders) {
        if (f.parent_id === currId && !allowedSubtree.has(f.id)) {
          allowedSubtree.add(f.id);
          queue.push(f.id);
        }
      }
    }

    const requestedFolderId = req.nextUrl.searchParams.get("folderId");
    const activeFolder =
      requestedFolderId && allowedSubtree.has(requestedFolderId)
        ? folderById.get(requestedFolderId)!
        : rootFolder;

    // Build breadcrumbs strictly from rootFolder down to activeFolder
    const breadcrumbs: { id: string; nombre: string }[] = [];
    let curr: (typeof folders)[number] | undefined = activeFolder;
    let depth = 0;
    while (curr && depth < 32) {
      breadcrumbs.unshift({ id: curr.id, nombre: curr.nombre });
      if (curr.id === rootFolder.id) break;
      curr = curr.parent_id ? folderById.get(curr.parent_id) : undefined;
      depth++;
    }

    const subfolders = folders.filter((f) => f.parent_id === activeFolder.id);
    const { data: files } = await supabase
      .from("st_archivos")
      .select("id, carpeta_id, nombre, mime_type, size_bytes, created_at")
      .eq("carpeta_id", activeFolder.id)
      .is("deleted_at", null)
      .order("es_informe_principal", { ascending: false })
      .order("nombre", { ascending: true });

    return NextResponse.json({
      status: "ok",
      type: "carpeta",
      titulo: link.titulo || rootFolder.nombre,
      empresaNombre: empresa?.razon_social || null,
      expiresAt: link.expires_at,
      rootFolderId: rootFolder.id,
      activeFolderId: activeFolder.id,
      breadcrumbs,
      subfolders,
      files: files || [],
    });
  } catch (err) {
    console.error("[api/compartido/[token]] GET Error:", err);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const body = await req.json();
    const password = String(body?.password || "").trim();

    if (!password) {
      return NextResponse.json(
        { error: "Ingrese la clave de acceso" },
        { status: 400 },
      );
    }

    const supabase = await createAdminClient();
    const { data: link } = await supabase
      .from("st_share_links")
      .select("token, password_hash, expires_at, revoked_at")
      .eq("token", token)
      .maybeSingle();

    if (!link || link.revoked_at) {
      return NextResponse.json({ error: "Enlace no disponible" }, { status: 404 });
    }
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ error: "Enlace expirado" }, { status: 410 });
    }

    if (link.password_hash) {
      const ok = await bcrypt.compare(password, link.password_hash);
      if (!ok) {
        return NextResponse.json({ error: "Clave incorrecta" }, { status: 401 });
      }
    }

    const expiresMs = Date.now() + 12 * 60 * 60 * 1000; // 12 hours
    const cookieValue = signShareUnlockCookie(token, expiresMs);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(getShareCookieName(token), cookieValue, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 12 * 60 * 60,
      path: "/",
    });
    return res;
  } catch (err) {
    console.error("[api/compartido/[token]] POST Error:", err);
    return NextResponse.json({ error: "Error verificando clave" }, { status: 500 });
  }
}
