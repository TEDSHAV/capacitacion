"use server";

import { createClient, createAdminClient } from "@/utils/supabase/server";
import { revalidatePath } from "next/cache";
import { cache } from "react";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { signSession, verifySession } from "@/lib/session-signing";
import {
  getClientIp,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
} from "@/lib/login-rate-limiter";
import { hashPassword, verifyPassword, isBcryptHash } from "@/lib/password-hashing";
import {
  encryptPortalPassword,
  generatePortalQrToken,
  isScryptHash,
  verifyScryptPassword,
} from "@/lib/portal-password-crypto";
import { toTitleCase } from "@/utils/string-utils";
import type {
  ClienteCredential,
  ClienteQrAccessContext,
  ClienteSession,
  ClienteCertificateFilters,
  ClienteMetrics,
  ClienteBatchSummary,
  ClienteCertificateRow,
  ClienteCarnetRow,
  ClienteFilterOptions,
  EmpresaLogo,
  HiddenBatchSummary,
  OrphanBatchSummary,
  LegacyLinkedBatchSummary,
  LegacyCertificatesOverview,
  EmpresaSedeOption,
  CatalogoCourseOption,
  ClienteServicioTecnicoRow,
  ClienteServiciosTecnicosFilters,
  ServicioTecnicoModulo,
  ClienteExpirationSummary,
  ClienteExpirationGroup,
  ClienteExpirationTimelinePoint,
  ClientePortalQueryResult,
  ExpirationBucket,
} from "@/types";

// ─── Auth Helpers ───

// Legacy SHA-256 hash for verifying old (unmigrated) credentials
function legacySha256Hash(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

/**
 * Verify that the caller is an authenticated internal PRISMA staff user
 * (`auth.users` + `public.usuarios`), NEVER a client/facilitator portal cookie
 * or unauthenticated request. Cached per Next.js request.
 */
const requirePrismaStaff = cache(
  async (): Promise<
    | { ok: true; authUserId: string; usuarioId: number; departamento: number | null }
    | { ok: false; error: string }
  > => {
    try {
      const supabase = await createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        return { ok: false, error: "No autorizado: sesión de personal requerida" };
      }

      const admin = await createAdminClient();
      const { data: usuario, error: userError } = await admin
        .from("usuarios")
        .select("id, departamento")
        .eq("id_auth", user.id)
        .maybeSingle();

      if (userError || !usuario) {
        return { ok: false, error: "No autorizado: usuario no registrado en PRISMA" };
      }

      return {
        ok: true,
        authUserId: user.id,
        usuarioId: usuario.id as number,
        departamento: (usuario.departamento as number | null) ?? null,
      };
    } catch {
      return { ok: false, error: "Error al verificar autorización" };
    }
  },
);

// ─── Credential Management (Admin) ───

export async function createClienteCredentials(
  empresaId: number,
  username: string,
  password: string,
  displayName?: string,
  cityId?: number | null,
  sedeIds?: number[] | null,
): Promise<{ success?: boolean; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  const supabase = await createAdminClient();
  const passwordHash = await hashPassword(password);
  const passwordEncrypted = encryptPortalPassword(password);
  const qrToken = generatePortalQrToken();

  const { error } = await supabase
    .from("cliente_credenciales")
    .insert({
      empresa_id: empresaId,
      username,
      password_hash: passwordHash,
      password_encrypted: passwordEncrypted,
      qr_token: qrToken,
      display_name: displayName || null,
      is_active: true,
      updated_at: new Date().toISOString(),
      id_ciudad: cityId || null,
      id_sede: sedeIds && sedeIds.length > 0 ? sedeIds : null,
    });

  if (error) {
    console.error("Error creating cliente credentials:", error);
    return { error: error.message };
  }

  revalidatePath("/dashboard/capacitacion");
  return { success: true };
}

export async function getClienteCredentials(
  empresaId: number,
): Promise<{ data?: ClienteCredential[]; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  const supabase = await createAdminClient();

  const { data, error } = await supabase
    .from("cliente_credenciales")
    .select("id, empresa_id, username, display_name, is_active, created_at, updated_at, id_ciudad, id_sede, qr_token, password_encrypted")
    .eq("empresa_id", empresaId)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error fetching cliente credentials:", error);
    return { error: error.message };
  }

  const safeData: ClienteCredential[] = (data || []).map((row) => ({
    id: row.id as number,
    empresa_id: row.empresa_id as number,
    username: row.username as string,
    display_name: (row.display_name as string | null) ?? null,
    is_active: Boolean(row.is_active),
    created_at: (row.created_at as string | null) ?? null,
    updated_at: (row.updated_at as string | null) ?? null,
    id_ciudad: (row.id_ciudad as number | null) ?? null,
    id_sede: (row.id_sede as number[] | null) ?? null,
    qr_token: (row.qr_token as string | null) ?? null,
    has_saved_password: Boolean(row.password_encrypted),
  }));

  return { data: safeData };
}

export async function updateClienteCredentials(
  credentialId: number,
  updates: {
    username?: string;
    password?: string;
    display_name?: string;
    is_active?: boolean;
    sedeIds?: number[] | null;
    cityId?: number | null;
  },
): Promise<{ success?: boolean; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  const supabase = await createAdminClient();

  const updateData: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (updates.username !== undefined) updateData.username = updates.username;
  if (updates.display_name !== undefined)
    updateData.display_name = updates.display_name;
  if (updates.is_active !== undefined) updateData.is_active = updates.is_active;
  if (updates.password) {
    updateData.password_hash = await hashPassword(updates.password);
    updateData.password_encrypted = encryptPortalPassword(updates.password);
  }
  if (updates.sedeIds !== undefined) {
    updateData.id_sede = updates.sedeIds && updates.sedeIds.length > 0 ? updates.sedeIds : null;
  }
  if (updates.cityId !== undefined) {
    updateData.id_ciudad = updates.cityId || null;
  }

  const { error } = await supabase
    .from("cliente_credenciales")
    .update(updateData)
    .eq("id", credentialId);

  if (error) {
    console.error("Error updating cliente credentials:", error);
    return { error: error.message };
  }

  revalidatePath("/dashboard/capacitacion");
  return { success: true };
}

export async function deleteClienteCredentials(
  credentialId: number,
): Promise<{ success?: boolean; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  const supabase = await createAdminClient();

  const { error } = await supabase
    .from("cliente_credenciales")
    .delete()
    .eq("id", credentialId);

  if (error) {
    console.error("Error deleting cliente credentials:", error);
    return { error: error.message };
  }

  revalidatePath("/dashboard/capacitacion");
  return { success: true };
}

export async function getClienteCompanies(): Promise<{
  data?: { id: number; razon_social: string; rif: string; es_cliente: boolean }[];
  error?: string;
}> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  const supabase = await createAdminClient();

  const { data, error } = await supabase
    .from("empresas")
    .select("id, razon_social, rif, es_cliente")
    .eq("es_cliente", true)
    .order("razon_social", { ascending: true });

  if (error) {
    console.error("Error fetching cliente companies:", error);
    return { error: error.message };
  }

  return { data: data || [] };
}

// ─── Portal Auth ───

export async function loginCliente(
  username: string,
  password: string,
): Promise<{ success?: boolean; error?: string }> {
  const supabase = await createAdminClient();

  // Rate limiting: check before hitting the DB
  const ip = await getClientIp();
  const rateLimit = await checkLoginRateLimit(ip, username);
  if (!rateLimit.allowed) {
    const minutes = Math.ceil(rateLimit.retryAfterMs / 60000);
    return {
      error: `Demasiados intentos fallidos. Intenta de nuevo en ${minutes} minuto(s).`,
    };
  }

  // Fetch credentials by username only (bcrypt hashes are non-deterministic)
  const { data: creds, error: credError } = await supabase
    .from("cliente_credenciales")
    .select("*, empresas(razon_social, empresa_logos(logo_url))")
    .eq("username", username)
    .eq("is_active", true)
    .maybeSingle();

  if (credError) {
    console.error("[Cliente Portal Login] Database error:", credError);
    return { error: "Error al verificar credenciales" };
  }

  if (!creds) {
    await recordLoginFailure(ip, username);
    return { error: "Credenciales inválidas o cuenta inactiva" };
  }

  // Verify password: support bcrypt, scrypt, and legacy SHA-256 hashes.
  // Also transparently backfill password_encrypted when missing so existing
  // accounts become retrievable in Credentials Manager upon next login.
  const storedHash: string = creds.password_hash;
  let passwordValid = false;
  let needsHashMigration = false;

  if (isBcryptHash(storedHash)) {
    passwordValid = await verifyPassword(password, storedHash);
  } else if (isScryptHash(storedHash)) {
    passwordValid = await verifyScryptPassword(password, storedHash);
  } else {
    passwordValid = legacySha256Hash(password) === storedHash;
    needsHashMigration = passwordValid;
  }

  if (passwordValid && (needsHashMigration || !creds.password_encrypted)) {
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (needsHashMigration) {
      patch.password_hash = await hashPassword(password);
    }
    if (!creds.password_encrypted) {
      patch.password_encrypted = encryptPortalPassword(password);
    }
    await supabase
      .from("cliente_credenciales")
      .update(patch)
      .eq("id", creds.id);
  }

  if (!passwordValid) {
    await recordLoginFailure(ip, username);
    return { error: "Credenciales inválidas o cuenta inactiva" };
  }

  // Clear rate-limit counter on successful login
  await clearLoginFailures(ip, username);

  const sessionData: ClienteSession = {
    id: creds.id,
    empresa_id: creds.empresa_id,
    empresa_nombre: creds.empresas?.razon_social || "Empresa",
    username: creds.username,
    display_name: creds.display_name ? toTitleCase(creds.display_name) : creds.display_name,
    id_ciudad: creds.id_ciudad ?? null,
    id_sede: creds.id_sede ?? null,
    logo_url: creds.empresas?.empresa_logos?.logo_url ?? null,
  };

  const cookieStore = await cookies();
  cookieStore.set("cliente_session", signSession(sessionData), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_COOKIE_SECURE !== "false",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30, // 30 days — persist until explicit logout
    path: "/",
  });

  return { success: true };
}

const verifyActiveClienteCredential = cache(
  async (credentialId: number, empresaId: number): Promise<boolean> => {
    try {
      const supabase = await createAdminClient();
      const { data: cred, error } = await supabase
        .from("cliente_credenciales")
        .select("id, empresa_id, is_active")
        .eq("id", credentialId)
        .eq("empresa_id", empresaId)
        .maybeSingle();

      if (error) {
        console.warn("[getClienteSession] Transient DB check error, relying on HMAC:", error);
        return true;
      }
      return Boolean(cred && cred.is_active !== false);
    } catch (err) {
      console.warn("[getClienteSession] Transient DB check error, relying on HMAC:", err);
      return true;
    }
  },
);

export async function getClienteSession(): Promise<ClienteSession | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get("cliente_session");
  if (!session) return null;
  const data = verifySession<ClienteSession>(session.value);
  if (
    !data ||
    typeof data.id !== "number" ||
    typeof data.empresa_id !== "number" ||
    data.empresa_id <= 0
  ) {
    return null;
  }

  const stillActive = await verifyActiveClienteCredential(data.id, data.empresa_id);
  if (!stillActive) {
    try {
      cookieStore.delete("cliente_session");
    } catch {
      // Called from a Server Component render where cookies are read-only
    }
    return null;
  }

  return {
    ...data,
    display_name: data.display_name ? toTitleCase(data.display_name) : data.display_name,
  };
}

export async function logoutCliente(): Promise<{ success: boolean }> {
  const cookieStore = await cookies();
  cookieStore.delete("cliente_session");
  return { success: true };
}

/**
 * Resolve public, non-sensitive branding context for a client gift QR token.
 * Never returns password hashes, ciphertext, IDs, or certificate data.
 */
export async function getClienteQrContext(
  qrToken: string,
): Promise<ClienteQrAccessContext> {
  const cleanToken = (qrToken || "").trim();
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(cleanToken)) {
    return { valid: false };
  }

  try {
    const supabase = await createAdminClient();
    const { data: cred, error } = await supabase
      .from("cliente_credenciales")
      .select("username, display_name, is_active, empresas(razon_social, empresa_logos(logo_url))")
      .eq("qr_token", cleanToken)
      .maybeSingle();

    if (error || !cred || cred.is_active === false) {
      return { valid: false };
    }

    const empresa = cred.empresas as unknown as {
      razon_social?: string | null;
      empresa_logos?: { logo_url?: string | null } | null;
    } | null;

    return {
      valid: true,
      username: cred.username as string,
      display_name: cred.display_name ? toTitleCase(cred.display_name as string) : null,
      empresa_nombre: empresa?.razon_social || "Empresa Cliente",
      logo_url: empresa?.empresa_logos?.logo_url ?? null,
    };
  } catch (err) {
    console.error("[getClienteQrContext] Error:", err);
    return { valid: false };
  }
}

// ─── Data Actions ───

async function verifyClienteEmpresa(empresaId: number): Promise<boolean> {
  const session = await getClienteSession();
  return !!session && session.empresa_id === empresaId;
}

async function getSessionCityId(): Promise<number | null> {
  const session = await getClienteSession();
  return session?.id_ciudad ?? null;
}

async function getSessionSedeIds(): Promise<number[] | null> {
  const session = await getClienteSession();
  return session?.id_sede ?? null;
}

// ─── OSI visibility ("Ocultar para cliente") ───

// Cached per request: the set of nro_osi_secuencial values that are explicitly
// marked VISIBLE for the cliente portal. With the inverted logic, OSIs are
// hidden by default (no row = hidden); staff must explicitly toggle them to
// visible (oculto=false) for clients to see them.
// Uses the admin client to bypass any RLS on the control table.
const getVisibleOsiIds = cache(async (): Promise<Set<number>> => {
  try {
    const supabase = await createAdminClient();
    // Join with ejecucion_osi to get nro_osi_secuencial, which is what
    // certificados.nro_osi references (and carnets via certificados.id_certificado).
    // Also select nro_osi for orphan batches (no ejecucion_osi row).
    // Use !left so rows with osi_id=null (orphans) aren't excluded by
    // an inner join on ejecucion_osi.
    const { data, error } = await supabase
      .from("osi_visibilidad_cliente")
      .select("osi_id, nro_osi, ejecucion_osi!left(nro_osi_secuencial)")
      .eq("oculto", false);
    if (error) {
      console.error("[getVisibleOsiIds] Error:", JSON.stringify(error));
      return new Set();
    }
    const ids = new Set<number>();
    for (const r of data || []) {
      // Orphan batches use nro_osi directly (no ejecucion_osi row)
      if (r.nro_osi != null) {
        ids.add(r.nro_osi as number);
        continue;
      }
      // Normal OSIs resolve via the ejecucion_osi join
      const osiRow = r.ejecucion_osi as unknown as { nro_osi_secuencial: string } | null;
      if (osiRow?.nro_osi_secuencial) {
        const nro = parseInt(osiRow.nro_osi_secuencial, 10);
        if (!isNaN(nro)) ids.add(nro);
      }
    }
    return ids;
  } catch (err) {
    console.error("[getVisibleOsiIds] Unexpected error:", err);
    return new Set();
  }
});

// Single-OSI check used by the batch-download API routes.
// With inverted logic: hidden by default, visible only if explicitly marked.
export async function isOsiHiddenForCliente(osiId: number): Promise<boolean> {
  if (!Number.isFinite(osiId) || osiId <= 0) return true;
  const visible = await getVisibleOsiIds();
  return !visible.has(osiId);
}

export async function getClienteCertificates(
  empresaId: number,
  filters: ClienteCertificateFilters,
  page: number = 1,
  itemsPerPage: number = 10,
): Promise<{ data?: ClienteCertificateRow[]; totalCount?: number; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { error: "No autorizado" };
  }
  const sessionCityId = await getSessionCityId();
  const sessionSedeIds = await getSessionSedeIds();
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  const visibleArr = [...visibleOsiIds];
  if (visibleArr.length === 0) return { data: [], totalCount: 0 };

  // When filtering by OSI number, query directly since the RPC doesn't support nro_osi
  if (filters.nroOsi) {
    if (!visibleOsiIds.has(filters.nroOsi)) {
      return { data: [], totalCount: 0 };
    }

    const from = (page - 1) * itemsPerPage;
    const to = from + itemsPerPage - 1;

    // If the user searched by this exact OSI number (e.g. "1234" or "OSI 1234"),
    // don't filter out participants when expanding that OSI.
    const rawSearch = (filters.searchTerm || "").trim();
    const osiSearchMatch = rawSearch.match(/^(?:osi[\s#-]*)?(\d+)$/i);
    const isExactOsiSearch =
      osiSearchMatch != null && parseInt(osiSearchMatch[1], 10) === filters.nroOsi;

    let query = supabase
      .from("certificados")
      .select(
        `id, uuid, fecha_emision, fecha_vencimiento, is_active, calificacion, nro_osi, snapshot_contenido,
         participantes_certificados!inner(nombre, cedula, nacionalidad),
         catalogo_servicios!left(id, nombre, emite_carnet),
         cat_estados_venezuela!left(id, nombre_estado),
         cat_ciudades!left(id, nombre_ciudad),
         empresas!inner(razon_social)`,
        { count: "exact" },
      )
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .eq("nro_osi", filters.nroOsi);

    if (sessionSedeIds && sessionSedeIds.length > 0) query = query.in("id_sede", sessionSedeIds);
    else if (sessionCityId) query = query.eq("id_ciudad", sessionCityId);
    if (filters.sedeId) query = query.eq("id_sede", filters.sedeId);
    if (filters.cityId) query = query.eq("id_ciudad", filters.cityId);

    if (rawSearch && !isExactOsiSearch) {
      query = query.or(
        `nombre.ilike.%${rawSearch}%,cedula.ilike.%${rawSearch}%`,
        { referencedTable: "participantes_certificados" },
      );
    }

    if (filters.courseId) query = query.eq("id_curso", filters.courseId);
    if (filters.stateId) query = query.eq("id_estado", filters.stateId);
    if (filters.dateFrom) query = query.gte("fecha_emision", filters.dateFrom);
    if (filters.dateTo) query = query.lte("fecha_emision", filters.dateTo);

    query = query.order("fecha_emision", { ascending: false }).range(from, to);

    const { data, error, count } = await query;

    if (error) {
      console.error("Error fetching cliente certificates by OSI:", error);
      return { error: error.message };
    }

    const certIds = (data || []).map((r: Record<string, unknown>) => r.id as number).filter(Boolean);
    const carnetByCertId = new Map<number, number>();
    if (certIds.length > 0) {
      const { data: carnetRows } = await supabase
        .from("carnets")
        .select("id, id_certificado")
        .eq("id_empresa", empresaId)
        .eq("is_active", true)
        .in("id_certificado", certIds);
      for (const c of carnetRows || []) {
        if (c.id_certificado != null && !carnetByCertId.has(c.id_certificado)) {
          carnetByCertId.set(c.id_certificado, c.id);
        }
      }
    }

    let rows: ClienteCertificateRow[] = (data || []).map((row: Record<string, unknown>) => {
      const participant = row.participantes_certificados as Record<string, string>;
      const course = row.catalogo_servicios as Record<string, unknown> | null;
      const state = row.cat_estados_venezuela as Record<string, unknown> | null;
      const city = row.cat_ciudades as Record<string, unknown> | null;
      const company = row.empresas as Record<string, string>;

      let courseNombre = (course?.nombre as string) || "";
      if (!courseNombre && row.snapshot_contenido) {
        try {
          const snapshot = typeof row.snapshot_contenido === "string"
            ? JSON.parse(row.snapshot_contenido)
            : row.snapshot_contenido;
          courseNombre = snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "";
        } catch {
          // ignore parse errors
        }
      }

      const certId = row.id as number;
      const carnetId = carnetByCertId.get(certId) ?? null;

      return {
        id: certId,
        uuid: (row.uuid as string) || undefined,
        participant_nombre: participant?.nombre || "",
        participant_cedula: participant?.cedula || "",
        participant_nacionalidad: participant?.nacionalidad || "V",
        course_nombre: courseNombre,
        course_id: (course?.id as number) || 0,
        course_emite_carnet: carnetId != null,
        fecha_emision: (row.fecha_emision as string) || "",
        // Keep fecha_vencimiento empty in client portal participant rows
        fecha_vencimiento: "",
        is_active: (row.is_active as boolean) || false,
        nro_osi: (row.nro_osi as number) || 0,
        state_nombre_estado: (state?.nombre_estado as string) || "",
        state_id: (state?.id as number) || 0,
        city_nombre_ciudad: (city?.nombre_ciudad as string) || "",
        company_razon_social: (company?.razon_social as string) || "",
        calificacion: (row.calificacion as number) || 0,
        total_count: count || 0,
        carnet_id: carnetId,
      };
    });

    if (filters.type === "carnets") {
      rows = rows.filter((r) => r.carnet_id != null);
    }

    return { data: rows, totalCount: filters.type === "carnets" ? rows.length : count || 0 };
  }

  // When multiple sedes are assigned and no specific sede filter is selected,
  // use a direct query instead of the RPC (which only accepts a single sede ID)
  if (!filters.sedeId && sessionSedeIds && sessionSedeIds.length > 1) {
    const from = (page - 1) * itemsPerPage;
    const to = from + itemsPerPage - 1;

    let query = supabase
      .from("certificados")
      .select(
        `id, uuid, fecha_emision, fecha_vencimiento, is_active, calificacion, nro_osi, snapshot_contenido,
         participantes_certificados!inner(nombre, cedula, nacionalidad),
         catalogo_servicios!left(id, nombre, emite_carnet),
         cat_estados_venezuela!left(id, nombre_estado),
         cat_ciudades!left(id, nombre_ciudad),
         empresas!inner(razon_social)`,
        { count: "exact" },
      )
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .in("id_sede", sessionSedeIds);

    // Only include OSIs visible to the cliente portal
    if (visibleArr.length > 0) query = query.in("nro_osi", visibleArr);

    if (filters.searchTerm) {
      query = query.or(
        `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
        { referencedTable: "participantes_certificados" },
      );
    }
    if (filters.courseId) query = query.eq("id_curso", filters.courseId);
    if (filters.stateId) query = query.eq("id_estado", filters.stateId);
    if (filters.dateFrom) query = query.gte("fecha_emision", filters.dateFrom);
    if (filters.dateTo) query = query.lte("fecha_emision", filters.dateTo);

    query = query.order("fecha_emision", { ascending: false }).range(from, to);

    const { data: directData, error: directError, count: directCount } = await query;

    if (directError) {
      console.error("Error fetching cliente certificates (multi-sede):", directError);
      return { error: directError.message };
    }

    const multiCertIds = (directData || []).map((r: Record<string, unknown>) => r.id as number).filter(Boolean);
    const multiCarnetByCertId = new Map<number, number>();
    if (multiCertIds.length > 0) {
      const { data: carnetRows } = await supabase
        .from("carnets")
        .select("id, id_certificado")
        .eq("id_empresa", empresaId)
        .eq("is_active", true)
        .in("id_certificado", multiCertIds);
      for (const c of carnetRows || []) {
        if (c.id_certificado != null && !multiCarnetByCertId.has(c.id_certificado)) {
          multiCarnetByCertId.set(c.id_certificado, c.id);
        }
      }
    }

    const directRows: ClienteCertificateRow[] = (directData || []).map((row: Record<string, unknown>) => {
      const participant = row.participantes_certificados as Record<string, string>;
      const course = row.catalogo_servicios as Record<string, unknown> | null;
      const state = row.cat_estados_venezuela as Record<string, unknown> | null;
      const city = row.cat_ciudades as Record<string, unknown> | null;
      const company = row.empresas as Record<string, string>;

      let courseNombre = (course?.nombre as string) || "";
      if (!courseNombre && row.snapshot_contenido) {
        try {
          const snapshot = typeof row.snapshot_contenido === "string"
            ? JSON.parse(row.snapshot_contenido)
            : row.snapshot_contenido;
          courseNombre = snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "";
        } catch {
          // ignore parse errors
        }
      }

      const certId = row.id as number;
      const carnetId = multiCarnetByCertId.get(certId) ?? null;

      return {
        id: certId,
        uuid: (row.uuid as string) || undefined,
        participant_nombre: participant?.nombre || "",
        participant_cedula: participant?.cedula || "",
        participant_nacionalidad: participant?.nacionalidad || "V",
        course_nombre: courseNombre,
        course_id: (course?.id as number) || 0,
        course_emite_carnet: carnetId != null,
        fecha_emision: (row.fecha_emision as string) || "",
        fecha_vencimiento: (row.fecha_vencimiento as string) || "",
        is_active: (row.is_active as boolean) || false,
        nro_osi: (row.nro_osi as number) || 0,
        state_nombre_estado: (state?.nombre_estado as string) || "",
        state_id: (state?.id as number) || 0,
        city_nombre_ciudad: (city?.nombre_ciudad as string) || "",
        company_razon_social: (company?.razon_social as string) || "",
        calificacion: (row.calificacion as number) || 0,
        total_count: directCount || 0,
        carnet_id: carnetId,
      };
    });

    return { data: directRows, totalCount: directCount || 0 };
  }

  // Direct query path: always filter to visible OSIs only (the RPC can't
  // restrict to a specific set of nro_osi values, so we use a direct query).
  const from = (page - 1) * itemsPerPage;
  const to = from + itemsPerPage - 1;

  let query = supabase
    .from("certificados")
    .select(
      `id, uuid, fecha_emision, fecha_vencimiento, is_active, calificacion, nro_osi, snapshot_contenido,
       participantes_certificados!inner(nombre, cedula, nacionalidad),
       catalogo_servicios!left(id, nombre, emite_carnet),
       cat_estados_venezuela!left(id, nombre_estado),
       cat_ciudades!left(id, nombre_ciudad),
       empresas!inner(razon_social)`,
      { count: "exact" },
    )
    .eq("id_empresa", empresaId)
    .eq("is_active", true)
    .in("nro_osi", visibleArr);

  if (filters.sedeId) query = query.eq("id_sede", filters.sedeId);
  else if (sessionSedeIds && sessionSedeIds.length === 1) query = query.eq("id_sede", sessionSedeIds[0]);
  else if (sessionSedeIds && sessionSedeIds.length > 1) query = query.in("id_sede", sessionSedeIds);
  else if (sessionCityId) query = query.eq("id_ciudad", sessionCityId);

  if (filters.searchTerm) {
    query = query.or(
      `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
      { referencedTable: "participantes_certificados" },
    );
  }
  if (filters.courseId) query = query.eq("id_curso", filters.courseId);
  if (filters.stateId) query = query.eq("id_estado", filters.stateId);
  if (filters.dateFrom) query = query.gte("fecha_emision", filters.dateFrom);
  if (filters.dateTo) query = query.lte("fecha_emision", filters.dateTo);

  query = query.order("fecha_emision", { ascending: false }).range(from, to);

  const { data: directData, error: directError, count: directCount } = await query;

  if (directError) {
    console.error("Error fetching cliente certificates (visible-only):", directError);
    return { error: directError.message };
  }

  const visibleCertIds = (directData || []).map((r: Record<string, unknown>) => r.id as number).filter(Boolean);
  const visibleCarnetByCertId = new Map<number, number>();
  if (visibleCertIds.length > 0) {
    const { data: carnetRows } = await supabase
      .from("carnets")
      .select("id, id_certificado")
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .in("id_certificado", visibleCertIds);
    for (const c of carnetRows || []) {
      if (c.id_certificado != null && !visibleCarnetByCertId.has(c.id_certificado)) {
        visibleCarnetByCertId.set(c.id_certificado, c.id);
      }
    }
  }

  const directRows: ClienteCertificateRow[] = (directData || []).map((row: Record<string, unknown>) => {
    const participant = row.participantes_certificados as Record<string, string>;
    const course = row.catalogo_servicios as Record<string, unknown> | null;
    const state = row.cat_estados_venezuela as Record<string, unknown> | null;
    const city = row.cat_ciudades as Record<string, unknown> | null;
    const company = row.empresas as Record<string, string>;

    let courseNombre = (course?.nombre as string) || "";
    if (!courseNombre && row.snapshot_contenido) {
      try {
        const snapshot = typeof row.snapshot_contenido === "string"
          ? JSON.parse(row.snapshot_contenido)
          : row.snapshot_contenido;
        courseNombre = snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "";
      } catch {
        // ignore parse errors
      }
    }

    const certId = row.id as number;
    const carnetId = visibleCarnetByCertId.get(certId) ?? null;

    return {
      id: certId,
      uuid: (row.uuid as string) || undefined,
      participant_nombre: participant?.nombre || "",
      participant_cedula: participant?.cedula || "",
      participant_nacionalidad: participant?.nacionalidad || "V",
      course_nombre: courseNombre,
      course_id: (course?.id as number) || 0,
      course_emite_carnet: carnetId != null,
      fecha_emision: (row.fecha_emision as string) || "",
      fecha_vencimiento: (row.fecha_vencimiento as string) || "",
      is_active: (row.is_active as boolean) || false,
      nro_osi: (row.nro_osi as number) || 0,
      state_nombre_estado: (state?.nombre_estado as string) || "",
      state_id: (state?.id as number) || 0,
      city_nombre_ciudad: (city?.nombre_ciudad as string) || "",
      company_razon_social: (company?.razon_social as string) || "",
      calificacion: (row.calificacion as number) || 0,
      total_count: directCount || 0,
      carnet_id: carnetId,
    };
  });

  return { data: directRows, totalCount: directCount || 0 };
}

export async function getClienteCarnets(
  empresaId: number,
  filters: ClienteCertificateFilters,
  page: number = 1,
  itemsPerPage: number = 10,
): Promise<{ data?: ClienteCarnetRow[]; totalCount?: number; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { error: "No autorizado" };
  }
  const sessionCityId = await getSessionCityId();
  const sessionSedeIds = await getSessionSedeIds();
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  const visibleArr = [...visibleOsiIds];
  if (visibleArr.length === 0) return { data: [], totalCount: 0 };

  const from = (page - 1) * itemsPerPage;
  const to = from + itemsPerPage - 1;

  let query = supabase
    .from("carnets")
    .select(
      `id, nombre_participante, cedula_participante, titulo_curso, 
       fecha_emision, fecha_vencimiento, is_active, id_empresa, 
       id_certificado, id_osi,
       certificados!inner(id_estado, fecha_emision, nro_osi, id_ciudad, id_sede, is_active)`,
      { count: "exact" },
    )
    .eq("id_empresa", empresaId)
    .eq("is_active", true)
    .eq("certificados.is_active", true);

  // Only include OSIs visible to the cliente portal
  if (visibleArr.length > 0) query = query.in("certificados.nro_osi", visibleArr);

  if (sessionSedeIds && sessionSedeIds.length > 0) {
    query = query.in("certificados.id_sede", sessionSedeIds);
  } else if (sessionCityId) {
    query = query.eq("certificados.id_ciudad", sessionCityId);
  }

  if (filters.nroOsi) {
    query = query.eq("certificados.nro_osi", filters.nroOsi);
  }

  if (filters.searchTerm) {
    query = query.or(
      `nombre_participante.ilike.%${filters.searchTerm}%,cedula_participante.ilike.%${filters.searchTerm}%`,
    );
  }

  if (filters.dateFrom) {
    query = query.gte("fecha_emision", filters.dateFrom);
  }

  if (filters.dateTo) {
    query = query.lte("fecha_emision", filters.dateTo);
  }

  query = query
    .order("fecha_emision", { ascending: false })
    .range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error("Error fetching cliente carnets:", error);
    return { error: error.message };
  }

  return { data: (data as ClienteCarnetRow[]) || [], totalCount: count || 0 };
}

export async function getClienteMetrics(
  empresaId: number,
  filters?: ClienteCertificateFilters,
): Promise<{ data?: ClienteMetrics; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { error: "No autorizado" };
  }
  const sessionCityId = await getSessionCityId();
  const sessionSedeIds = await getSessionSedeIds();
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  const visibleArr = [...visibleOsiIds];
  if (visibleArr.length === 0) return { data: { totalCertificates: 0, totalCarnets: 0, totalParticipants: 0, courseWithMostParticipants: null, certificatesByCourse: [] } };

  // Count total certificates for this company
  let certCountQuery = filters?.searchTerm
    ? supabase
        .from("certificados")
        .select("id, participantes_certificados!inner(nombre, cedula)", { count: "exact", head: true })
    : supabase
        .from("certificados")
        .select("id", { count: "exact", head: true });

  certCountQuery = certCountQuery
    .eq("id_empresa", empresaId)
    .eq("is_active", true);

  if (visibleArr.length > 0) certCountQuery = certCountQuery.in("nro_osi", visibleArr);
  if (sessionSedeIds && sessionSedeIds.length > 0) certCountQuery = certCountQuery.in("id_sede", sessionSedeIds);
  else if (sessionCityId) certCountQuery = certCountQuery.eq("id_ciudad", sessionCityId);

  if (filters?.sedeId) certCountQuery = certCountQuery.eq("id_sede", filters.sedeId);
  if (filters?.cityId) certCountQuery = certCountQuery.eq("id_ciudad", filters.cityId);
  if (filters?.courseId) certCountQuery = certCountQuery.eq("id_curso", filters.courseId);
  if (filters?.dateFrom) certCountQuery = certCountQuery.gte("fecha_emision", filters.dateFrom);
  if (filters?.dateTo) certCountQuery = certCountQuery.lte("fecha_emision", filters.dateTo);
  if (filters?.searchTerm) {
    certCountQuery = certCountQuery.or(
      `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
      { referencedTable: "participantes_certificados" },
    );
  }

  const { count: certCount, error: certError } = await certCountQuery;

  if (certError) {
    console.error("Error counting certificates:", certError);
  }

  // Count carnets for this company (filter by visible OSIs, city and sede via certificados join)
  let carnetCountQuery = supabase
    .from("carnets")
    .select(
      "id, certificados!inner(nro_osi, id_ciudad, id_sede, is_active)",
      { count: "exact", head: true },
    )
    .eq("id_empresa", empresaId)
    .eq("is_active", true)
    .eq("certificados.is_active", true);

  if (visibleArr.length > 0) carnetCountQuery = carnetCountQuery.in("certificados.nro_osi", visibleArr);
  if (sessionSedeIds && sessionSedeIds.length > 0) {
    carnetCountQuery = carnetCountQuery.in("certificados.id_sede", sessionSedeIds);
  } else if (sessionCityId) {
    carnetCountQuery = carnetCountQuery.eq("certificados.id_ciudad", sessionCityId);
  }

  if (filters?.sedeId) carnetCountQuery = carnetCountQuery.eq("certificados.id_sede", filters.sedeId);
  if (filters?.cityId) carnetCountQuery = carnetCountQuery.eq("certificados.id_ciudad", filters.cityId);
  if (filters?.courseId) carnetCountQuery = carnetCountQuery.eq("id_curso", filters.courseId);
  if (filters?.dateFrom) carnetCountQuery = carnetCountQuery.gte("fecha_emision", filters.dateFrom);
  if (filters?.dateTo) carnetCountQuery = carnetCountQuery.lte("fecha_emision", filters.dateTo);
  if (filters?.searchTerm) {
    carnetCountQuery = carnetCountQuery.or(
      `nombre_participante.ilike.%${filters.searchTerm}%,cedula_participante.ilike.%${filters.searchTerm}%`,
    );
  }

  const { count: carnetCount, error: carnetError } = await carnetCountQuery;

  if (carnetError) {
    console.error("Error counting carnets:", carnetError);
  }

  // Count unique participants from certificates. We must fetch the rows and
  // dedupe id_participante ourselves: a head:true count would return the number
  // of certificate rows (one per certificate), not distinct participants, which
  // made totalParticipants always equal totalCertificates. Matches the pattern
  // used in reportes.ts (uniqueParticipants Set).
  let participantQuery = filters?.searchTerm
    ? supabase
        .from("certificados")
        .select("id_participante, participantes_certificados!inner(nombre, cedula)")
    : supabase
        .from("certificados")
        .select("id_participante");

  participantQuery = participantQuery
    .eq("id_empresa", empresaId)
    .eq("is_active", true);

  if (visibleArr.length > 0) participantQuery = participantQuery.in("nro_osi", visibleArr);
  if (sessionSedeIds && sessionSedeIds.length > 0) participantQuery = participantQuery.in("id_sede", sessionSedeIds);
  else if (sessionCityId) participantQuery = participantQuery.eq("id_ciudad", sessionCityId);

  if (filters?.sedeId) participantQuery = participantQuery.eq("id_sede", filters.sedeId);
  if (filters?.cityId) participantQuery = participantQuery.eq("id_ciudad", filters.cityId);
  if (filters?.courseId) participantQuery = participantQuery.eq("id_curso", filters.courseId);
  if (filters?.dateFrom) participantQuery = participantQuery.gte("fecha_emision", filters.dateFrom);
  if (filters?.dateTo) participantQuery = participantQuery.lte("fecha_emision", filters.dateTo);
  if (filters?.searchTerm) {
    participantQuery = participantQuery.or(
      `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
      { referencedTable: "participantes_certificados" },
    );
  }

  const { data: rawParticipantData, error: participantError } =
    await participantQuery;

  if (participantError) {
    console.error("Error counting participants:", participantError);
  }

  const participantData = rawParticipantData as Array<{ id_participante?: number | null }> | null;
  const uniqueParticipants = new Set<number>();
  for (const row of participantData || []) {
    const pid = row.id_participante;
    if (pid != null) uniqueParticipants.add(pid as number);
  }
  const participantCount = uniqueParticipants.size;

  // Get certificates by course for "course with most participants"
  let byCourseQuery = filters?.searchTerm
    ? supabase
        .from("certificados")
        .select("id_curso, snapshot_contenido, catalogo_servicios!left(id, nombre), participantes_certificados!inner(nombre, cedula)")
    : supabase
        .from("certificados")
        .select("id_curso, snapshot_contenido, catalogo_servicios!left(id, nombre)");

  byCourseQuery = byCourseQuery
    .eq("id_empresa", empresaId)
    .eq("is_active", true);

  if (visibleArr.length > 0) byCourseQuery = byCourseQuery.in("nro_osi", visibleArr);
  if (sessionSedeIds && sessionSedeIds.length > 0) byCourseQuery = byCourseQuery.in("id_sede", sessionSedeIds);
  else if (sessionCityId) byCourseQuery = byCourseQuery.eq("id_ciudad", sessionCityId);

  if (filters?.sedeId) byCourseQuery = byCourseQuery.eq("id_sede", filters.sedeId);
  if (filters?.cityId) byCourseQuery = byCourseQuery.eq("id_ciudad", filters.cityId);
  if (filters?.courseId) byCourseQuery = byCourseQuery.eq("id_curso", filters.courseId);
  if (filters?.dateFrom) byCourseQuery = byCourseQuery.gte("fecha_emision", filters.dateFrom);
  if (filters?.dateTo) byCourseQuery = byCourseQuery.lte("fecha_emision", filters.dateTo);
  if (filters?.searchTerm) {
    byCourseQuery = byCourseQuery.or(
      `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
      { referencedTable: "participantes_certificados" },
    );
  }

  const { data: rawByCourseData, error: byCourseError } = await byCourseQuery;
  const byCourseData = rawByCourseData as Array<{
    id_curso?: number | null;
    snapshot_contenido?: unknown;
    catalogo_servicios?: { id: number; nombre: string } | null;
  }> | null;

  const courseMap = new Map<number, { name: string; count: number }>();
  if (!byCourseError && byCourseData) {
    for (const row of byCourseData) {
      const courseInfo = row.catalogo_servicios as unknown as {
        id: number;
        nombre: string;
      } | null;
      const courseId = courseInfo?.id || (row.id_curso as number) || 0;
      let courseName = courseInfo?.nombre || "";
      if (!courseName && row.snapshot_contenido) {
        try {
          const snapshot = typeof row.snapshot_contenido === "string"
            ? JSON.parse(row.snapshot_contenido)
            : row.snapshot_contenido;
          courseName = snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "";
        } catch {
          // ignore parse errors
        }
      }
      if (!courseName) courseName = "Curso sin nombre";

      if (courseId) {
        const existing = courseMap.get(courseId);
        if (existing) {
          existing.count++;
        } else {
          courseMap.set(courseId, { name: courseName, count: 1 });
        }
      }
    }
  }

  let courseWithMost: {
    courseId: number;
    courseName: string;
    count: number;
  } | null = null;
  const certificatesByCourse: {
    courseId: number;
    courseName: string;
    count: number;
  }[] = [];

  for (const [courseId, info] of courseMap) {
    certificatesByCourse.push({
      courseId,
      courseName: info.name,
      count: info.count,
    });
    if (!courseWithMost || info.count > courseWithMost.count) {
      courseWithMost = {
        courseId,
        courseName: info.name,
        count: info.count,
      };
    }
  }

  certificatesByCourse.sort((a, b) => b.count - a.count);

  const metrics: ClienteMetrics = {
    totalCertificates: certCount || 0,
    totalCarnets: carnetCount || 0,
    totalParticipants: participantCount || 0,
    courseWithMostParticipants: courseWithMost,
    certificatesByCourse: certificatesByCourse.slice(0, 5),
  };

  return { data: metrics };
}

export async function getClienteRecentBatches(
  empresaId: number,
  limit: number = 5,
): Promise<{ data?: ClienteBatchSummary[]; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { error: "No autorizado" };
  }
  const sessionCityId = await getSessionCityId();
  const sessionSedeIds = await getSessionSedeIds();
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  const visibleArr = [...visibleOsiIds];
  if (visibleArr.length === 0) return { data: [] };

  // Fetch certificates grouped by nro_osi — get all for this company first
  let batchQuery = supabase
    .from("certificados")
    .select(
      `id, nro_osi, fecha_emision, id_curso, id_ciudad, id_sede, snapshot_contenido,
       catalogo_servicios!left(nombre),
       cat_ciudades!left(id, nombre_ciudad),
       empresa_sedes!left(id, nombre_sede)`,
    )
    .eq("id_empresa", empresaId)
    .eq("is_active", true)
    .not("nro_osi", "is", null);
  if (visibleArr.length > 0) batchQuery = batchQuery.in("nro_osi", visibleArr);
  if (sessionSedeIds && sessionSedeIds.length > 0) batchQuery = batchQuery.in("id_sede", sessionSedeIds);
  else if (sessionCityId) batchQuery = batchQuery.eq("id_ciudad", sessionCityId);
  const { data, error } = await batchQuery
    .order("fecha_emision", { ascending: false })
    .limit(10000);

  if (error) {
    console.error("Error fetching recent batches:", error);
    return { error: error.message };
  }

  if (!data || data.length === 0) {
    return { data: [] };
  }

  // Group by nro_osi in JS (Supabase can't do GROUP BY easily)
  const batchMap = new Map<number, ClienteBatchSummary>();

  for (const row of data) {
    const nroOsi = row.nro_osi as number;
    if (!nroOsi) continue;

    const cityInfo = row.cat_ciudades as unknown as { nombre_ciudad: string } | null;
    const sedeInfo = row.empresa_sedes as unknown as { nombre_sede: string } | null;

    if (!batchMap.has(nroOsi)) {
      const courseInfo = row.catalogo_servicios as unknown as {
        nombre: string;
      } | null;
      const courseNombre = extractCourseName(courseInfo?.nombre, row.snapshot_contenido);
      batchMap.set(nroOsi, {
        nro_osi: nroOsi,
        course_name: courseNombre || "N/A",
        fecha_emision: row.fecha_emision || "",
        participant_count: 0,
        certificate_ids: [],
        city_names: [],
        sede_names: [],
      });
    }

    const batch = batchMap.get(nroOsi)!;
    batch.participant_count++;
    batch.certificate_ids.push(row.id);
    if (cityInfo?.nombre_ciudad && !batch.city_names.includes(cityInfo.nombre_ciudad)) {
      batch.city_names.push(cityInfo.nombre_ciudad);
    }
    if (sedeInfo?.nombre_sede && !batch.sede_names.includes(sedeInfo.nombre_sede)) {
      batch.sede_names.push(sedeInfo.nombre_sede);
    }
  }

  // Sort by fecha_emision desc and take top N
  const batches = Array.from(batchMap.values())
    .sort(
      (a, b) =>
        new Date(b.fecha_emision).getTime() -
        new Date(a.fecha_emision).getTime(),
    )
    .slice(0, limit);

  return { data: batches };
}

export async function getClienteBatchesFiltered(
  empresaId: number,
  filters: ClienteCertificateFilters,
  page: number = 1,
  itemsPerPage: number = 10,
): Promise<{ data?: ClienteBatchSummary[]; totalCount?: number; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { error: "No autorizado" };
  }
  const sessionCityId = await getSessionCityId();
  const sessionSedeIds = await getSessionSedeIds();
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  const visibleArr = [...visibleOsiIds];
  if (visibleArr.length === 0) return { data: [], totalCount: 0 };

  let query = supabase
    .from("certificados")
    .select(
      `id, nro_osi, fecha_emision, id_curso, snapshot_contenido, id_ciudad, id_sede,
       catalogo_servicios!left(nombre),
       participantes_certificados!inner(nombre, cedula, nacionalidad),
       cat_ciudades!left(id, nombre_ciudad),
       empresa_sedes!left(id, nombre_sede)`,
    )
    .eq("id_empresa", empresaId)
    .eq("is_active", true)
    .not("nro_osi", "is", null);

  // Only include OSIs visible to the cliente portal
  if (visibleArr.length > 0) {
    query = query.in("nro_osi", visibleArr);
  }

  if (sessionSedeIds && sessionSedeIds.length > 0) query = query.in("id_sede", sessionSedeIds);
  else if (sessionCityId) query = query.eq("id_ciudad", sessionCityId);
  if (filters.sedeId) query = query.eq("id_sede", filters.sedeId);
  if (filters.cityId) query = query.eq("id_ciudad", filters.cityId);

  if (filters.courseId) query = query.eq("id_curso", filters.courseId);
  if (filters.stateId) query = query.eq("id_estado", filters.stateId);
  if (filters.dateFrom) query = query.gte("fecha_emision", filters.dateFrom);
  if (filters.dateTo) query = query.lte("fecha_emision", filters.dateTo);
  if (filters.searchTerm) {
    query = query.or(
      `nombre.ilike.%${filters.searchTerm}%,cedula.ilike.%${filters.searchTerm}%`,
      { referencedTable: "participantes_certificados" },
    );
  }

  query = query.order("fecha_emision", { ascending: false }).limit(10000);

  const { data, error } = await query;

  if (error) {
    console.error("Error fetching cliente batches filtered:", error);
    return { error: error.message };
  }

  if (!data || data.length === 0) {
    return { data: [], totalCount: 0 };
  }

  // Group by nro_osi in JS
  const batchMap = new Map<number, ClienteBatchSummary>();

  for (const row of data) {
    const nroOsi = row.nro_osi as number;
    if (!nroOsi) continue;

    const cityInfo = row.cat_ciudades as unknown as { nombre_ciudad: string } | null;
    const sedeInfo = row.empresa_sedes as unknown as { nombre_sede: string } | null;

    if (!batchMap.has(nroOsi)) {
      const courseInfo = row.catalogo_servicios as unknown as { nombre: string };
      let courseNombre = courseInfo?.nombre || "";
      if (!courseNombre && row.snapshot_contenido) {
        try {
          const snapshot = typeof row.snapshot_contenido === "string"
            ? JSON.parse(row.snapshot_contenido)
            : row.snapshot_contenido;
          courseNombre = snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "N/A";
        } catch {
          // ignore parse errors
        }
      }
      batchMap.set(nroOsi, {
        nro_osi: nroOsi,
        course_name: courseNombre || "N/A",
        fecha_emision: row.fecha_emision || "",
        participant_count: 0,
        certificate_ids: [],
        city_names: [],
        sede_names: [],
      });
    }

    const batch = batchMap.get(nroOsi)!;
    batch.participant_count++;
    batch.certificate_ids.push(row.id);
    if (cityInfo?.nombre_ciudad && !batch.city_names.includes(cityInfo.nombre_ciudad)) {
      batch.city_names.push(cityInfo.nombre_ciudad);
    }
    if (sedeInfo?.nombre_sede && !batch.sede_names.includes(sedeInfo.nombre_sede)) {
      batch.sede_names.push(sedeInfo.nombre_sede);
    }
  }

  // Sort by fecha_emision desc
  const allBatches = Array.from(batchMap.values()).sort(
    (a, b) =>
      new Date(b.fecha_emision).getTime() -
      new Date(a.fecha_emision).getTime(),
  );

  const totalCount = allBatches.length;
  const from = (page - 1) * itemsPerPage;
  const paginatedBatches = allBatches.slice(from, from + itemsPerPage);

  return { data: paginatedBatches, totalCount };
}

export async function getClienteFilterOptions(
  empresaId: number,
): Promise<{ data?: ClienteFilterOptions; error?: string }> {
  const session = await getClienteSession();
  if (!session || session.empresa_id !== empresaId) {
    return { error: "No autorizado" };
  }
  const sessionCityId = session.id_ciudad ?? null;
  const sessionSedeIds = session.id_sede ?? null;
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();
  if (visibleOsiIds.size === 0) {
    return { data: { courses: [], states: [], cities: [], sedes: [] } };
  }

  // Single paginated pass over this company's active certificates to build
  // courses, cities, and sedes options (replaces 3 sequential queries and
  // avoids PostgREST's 1000-row cap and long .in() URLs).
  const certRows = await fetchAllPages<Record<string, unknown>>((from, to) => {
    let q = supabase
      .from("certificados")
      .select(
        `nro_osi, id_curso, id_ciudad, id_sede,
         catalogo_servicios!left(id, nombre),
         cat_ciudades!left(id, nombre_ciudad),
         empresa_sedes!left(id, nombre_sede)`,
      )
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .not("nro_osi", "is", null);

    if (sessionSedeIds && sessionSedeIds.length > 0) q = q.in("id_sede", sessionSedeIds);
    else if (sessionCityId) q = q.eq("id_ciudad", sessionCityId);

    return q.range(from, to);
  });

  const courseMap = new Map<number, string>();
  const cityMap = new Map<number, string>();
  const sedeMap = new Map<number, string>();

  for (const row of certRows) {
    const nroOsi = row.nro_osi as number | null;
    if (nroOsi == null || !visibleOsiIds.has(nroOsi)) continue;

    const courseInfo = row.catalogo_servicios as { id: number; nombre: string } | null;
    if (courseInfo?.id && courseInfo.nombre && !courseMap.has(courseInfo.id)) {
      courseMap.set(courseInfo.id, courseInfo.nombre);
    }

    const cityInfo = row.cat_ciudades as { id: number; nombre_ciudad: string } | null;
    if (cityInfo?.id && cityInfo.nombre_ciudad && !cityMap.has(cityInfo.id)) {
      cityMap.set(cityInfo.id, cityInfo.nombre_ciudad);
    }

    const sedeInfo = row.empresa_sedes as { id: number; nombre_sede: string } | null;
    if (sedeInfo?.id && sedeInfo.nombre_sede && !sedeMap.has(sedeInfo.id)) {
      sedeMap.set(sedeInfo.id, sedeInfo.nombre_sede);
    }
  }

  // Multi-sede client: ensure all assigned active sedes appear in the dropdown
  if (sessionSedeIds && sessionSedeIds.length > 1) {
    const { data: assignedSedes } = await supabase
      .from("empresa_sedes")
      .select("id, nombre_sede")
      .in("id", sessionSedeIds)
      .eq("esta_activo", true)
      .order("nombre_sede", { ascending: true });

    for (const s of assignedSedes || []) {
      sedeMap.set(s.id, s.nombre_sede);
    }
  }

  return {
    data: {
      courses: Array.from(courseMap.entries())
        .map(([id, nombre]) => ({ id, nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
      states: [],
      cities:
        sessionSedeIds && sessionSedeIds.length > 0
          ? []
          : Array.from(cityMap.entries())
              .map(([id, nombre_ciudad]) => ({ id, nombre_ciudad }))
              .sort((a, b) => a.nombre_ciudad.localeCompare(b.nombre_ciudad, "es")),
      sedes: Array.from(sedeMap.entries())
        .map(([id, nombre_sede]) => ({ id, nombre_sede }))
        .sort((a, b) => a.nombre_sede.localeCompare(b.nombre_sede, "es")),
    },
  };
}

// ─── Company Logo Management ───

export async function getEmpresaLogoAction(
  empresaId: number,
): Promise<{ data?: EmpresaLogo | null; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();
    const { data, error } = await supabase
      .from("empresa_logos")
      .select("*")
      .eq("empresa_id", empresaId)
      .maybeSingle();

    if (error) {
      console.error("Error fetching empresa logo:", error);
      return { error: error.message };
    }

    return { data: (data as EmpresaLogo) || null };
  } catch (error) {
    console.error("Error in getEmpresaLogoAction:", error);
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unknown error fetching logo",
    };
  }
}

export async function uploadEmpresaLogoAction(
  empresaId: number,
  base64Data: string,
): Promise<{ success?: boolean; error?: string; logoUrl?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();

    // Ensure the storage bucket exists
    const { data: buckets } = await supabase.storage.listBuckets();
    const bucketExists = buckets?.some((b) => b.name === "empresa-logos");
    if (!bucketExists) {
      const { error: bucketError } = await supabase.storage.createBucket(
        "empresa-logos",
        { public: true },
      );
      if (bucketError) {
        console.error("Error creating bucket:", bucketError);
        return { error: `Error creating storage bucket: ${bucketError.message}` };
      }
    }

    // Check if logo already exists (to delete old file)
    const { data: existing } = await supabase
      .from("empresa_logos")
      .select("storage_path")
      .eq("empresa_id", empresaId)
      .maybeSingle();

    if (existing?.storage_path) {
      await supabase.storage
        .from("empresa-logos")
        .remove([existing.storage_path]);
    }

    // Convert base64 to blob
    const base64Parts = base64Data.split(",");
    const base64String = base64Parts[1] || base64Parts[0];
    const buffer = Buffer.from(base64String, "base64");

    const timestamp = Date.now();
    const storagePath = `empresa-${empresaId}-${timestamp}.webp`;

    const { error: uploadError } = await supabase.storage
      .from("empresa-logos")
      .upload(storagePath, buffer, {
        contentType: "image/webp",
        upsert: false,
      });

    if (uploadError) {
      console.error("Error uploading logo:", uploadError);
      return { error: uploadError.message };
    }

    const { data: publicUrlData } = supabase.storage
      .from("empresa-logos")
      .getPublicUrl(storagePath);

    const logoUrl = publicUrlData.publicUrl;

    // Upsert into empresa_logos table
    const { error: dbError } = await supabase
      .from("empresa_logos")
      .upsert(
        {
          empresa_id: empresaId,
          logo_url: logoUrl,
          storage_path: storagePath,
          uploaded_at: new Date().toISOString(),
        },
        { onConflict: "empresa_id" },
      );

    if (dbError) {
      console.error("Error saving logo record:", dbError);
      return { error: dbError.message };
    }

    revalidatePath("/dashboard/capacitacion");
    return { success: true, logoUrl };
  } catch (error) {
    console.error("Error in uploadEmpresaLogoAction:", error);
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unknown error uploading logo",
    };
  }
}

export async function removeEmpresaLogoAction(
  empresaId: number,
): Promise<{ success?: boolean; error?: string }> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();

    const { data: existing } = await supabase
      .from("empresa_logos")
      .select("storage_path")
      .eq("empresa_id", empresaId)
      .maybeSingle();

    if (existing?.storage_path) {
      await supabase.storage
        .from("empresa-logos")
        .remove([existing.storage_path]);
    }

    const { error: dbError } = await supabase
      .from("empresa_logos")
      .delete()
      .eq("empresa_id", empresaId);

    if (dbError) {
      console.error("Error deleting logo record:", dbError);
      return { error: dbError.message };
    }

    revalidatePath("/dashboard/capacitacion");
    return { success: true };
  } catch (error) {
    console.error("Error in removeEmpresaLogoAction:", error);
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unknown error removing logo",
    };
  }
}

// ─── Hidden OSIs ("Pendiente de pago" cards) ───

// Returns minimal batch metadata for OSIs hidden from the cliente portal that
// belong to the given empresa (and the session's sede/ciudad scope). Deliberately
// omits certificate_ids and per-participant data so nothing downloadable leaks.
export async function getClienteHiddenBatches(
  empresaId: number,
): Promise<{ data?: HiddenBatchSummary[]; totalCount?: number; error?: string }> {
  const session = await getClienteSession();
  if (!session || session.empresa_id !== empresaId) {
    return { error: "No autorizado" };
  }
  const visibleOsiIds = await getVisibleOsiIds();
  const sessionCityId = session.id_ciudad ?? null;
  const sessionSedeIds = session.id_sede ?? null;
  const supabase = await createClient();

  const data = await fetchAllPages<Record<string, unknown>>((from, to) => {
    let query = supabase
      .from("certificados")
      .select(
        `id, nro_osi, fecha_emision, id_curso, snapshot_contenido, id_ciudad, id_sede,
         catalogo_servicios!left(nombre),
         cat_ciudades!left(id, nombre_ciudad),
         empresa_sedes!left(id, nombre_sede)`,
      )
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .not("nro_osi", "is", null);

    if (sessionSedeIds && sessionSedeIds.length > 0) query = query.in("id_sede", sessionSedeIds);
    else if (sessionCityId) query = query.eq("id_ciudad", sessionCityId);

    return query.order("fecha_emision", { ascending: false }).range(from, to);
  });

  if (data.length === 0) {
    return { data: [], totalCount: 0 };
  }

  // Group hidden OSIs by nro_osi (no certificate_ids leaked)
  const batchMap = new Map<number, HiddenBatchSummary>();

  for (const row of data) {
    const nroOsi = row.nro_osi as number;
    if (!nroOsi || visibleOsiIds.has(nroOsi)) continue;

    const cityInfo = row.cat_ciudades as unknown as { nombre_ciudad: string } | null;
    const sedeInfo = row.empresa_sedes as unknown as { nombre_sede: string } | null;

    if (!batchMap.has(nroOsi)) {
      const courseInfo = row.catalogo_servicios as unknown as { nombre: string } | null;
      const courseNombre = extractCourseName(courseInfo?.nombre, row.snapshot_contenido);
      batchMap.set(nroOsi, {
        nro_osi: nroOsi,
        course_name: courseNombre || "N/A",
        fecha_emision: (row.fecha_emision as string) || "",
        participant_count: 0,
        city_names: [],
        sede_names: [],
      });
    }

    const batch = batchMap.get(nroOsi)!;
    batch.participant_count++;
    if (cityInfo?.nombre_ciudad && !batch.city_names.includes(cityInfo.nombre_ciudad)) {
      batch.city_names.push(cityInfo.nombre_ciudad);
    }
    if (sedeInfo?.nombre_sede && !batch.sede_names.includes(sedeInfo.nombre_sede)) {
      batch.sede_names.push(sedeInfo.nombre_sede);
    }
  }

  const allBatches = Array.from(batchMap.values()).sort(
    (a, b) =>
      new Date(b.fecha_emision).getTime() -
      new Date(a.fecha_emision).getTime(),
  );

  return { data: allBatches, totalCount: allBatches.length };
}

// ─── Orphan batch visibility (admin-only tool) ───
//
// Certificates may exist with nro_osi values that don't correspond to any
// ejecucion_osi row. These "orphan" batches can't be toggled from the OSI
// list (no ejecucion_osi.id to reference), so this admin-only tool
// manages their visibility directly via the nro_osi column on
// osi_visibilidad_cliente.

export async function getOrphanCertificateBatches(): Promise<{
  data?: OrphanBatchSummary[];
  error?: string;
}> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();

    // 1. Fetch all distinct nro_osi values from certificates (including
    //    inactive ones — an orphan batch may have been anulled but still
    //    needs to be visible/hidden in the client portal).
    //    Paginate because Supabase has a server-side max of 1000 rows per
    //    request, regardless of the limit parameter.
    const certOsiSet = new Set<number>();
    let pageOffset = 0;
    const PAGE_SIZE = 1000;
    while (true) {
      const { data: pageData, error: pageError } = await supabase
        .from("certificados")
        .select("nro_osi")
        .not("nro_osi", "is", null)
        .range(pageOffset, pageOffset + PAGE_SIZE - 1);
      if (pageError) {
        console.error("Error fetching certificate nro_osi values:", pageError);
        return { error: pageError.message };
      }
      for (const row of pageData || []) {
        const nro = row.nro_osi as number;
        if (nro != null && !isNaN(nro)) certOsiSet.add(nro);
      }
      if (!pageData || pageData.length < PAGE_SIZE) break;
      pageOffset += PAGE_SIZE;
    }
    if (certOsiSet.size === 0) return { data: [] };

    // 2. Fetch all nro_osi_secuencial values from ejecucion_osi (paginated)
    const ejecOsiSet = new Set<number>();
    let ejecOffset = 0;
    while (true) {
      const { data: ejecOsis, error: ejecError } = await supabase
        .from("ejecucion_osi")
        .select("nro_osi_secuencial")
        .range(ejecOffset, ejecOffset + PAGE_SIZE - 1);
      if (ejecError) {
        console.error("Error fetching ejecucion_osi nro_osi_secuencial:", ejecError);
        return { error: ejecError.message };
      }
      for (const row of ejecOsis || []) {
        const nro = parseInt(row.nro_osi_secuencial as string, 10);
        if (!isNaN(nro)) ejecOsiSet.add(nro);
      }
      if (!ejecOsis || ejecOsis.length < PAGE_SIZE) break;
      ejecOffset += PAGE_SIZE;
    }

    // 3. Orphans = cert nro_osi values NOT in ejecucion_osi
    const orphanOsiNumbers = [...certOsiSet].filter(
      (nro) => !ejecOsiSet.has(nro),
    );
    if (orphanOsiNumbers.length === 0) return { data: [] };

    // 4. Fetch batch summaries for orphan nro_osi values.
    //    Batch the .in() queries to avoid URL length limits (Supabase/PostgREST
    //    caps GET request URLs). Use 200 IDs per batch.
    //    Paginate each batch because Supabase has a server-side max of 1000
    //    rows per request, regardless of the limit parameter.
    const BATCH_SIZE = 200;
    const batchData: Record<string, unknown>[] = [];
    for (let i = 0; i < orphanOsiNumbers.length; i += BATCH_SIZE) {
      const chunk = orphanOsiNumbers.slice(i, i + BATCH_SIZE);
      let batchOffset = 0;
      while (true) {
        const { data: chunkData, error: chunkError } = await supabase
          .from("certificados")
          .select(
            `id, nro_osi, fecha_emision, id_curso, snapshot_contenido, id_empresa, is_active, id_sede, id_plantilla_certificado,
             catalogo_servicios!left(nombre),
             empresas!left(razon_social),
             empresa_sedes!left(id, nombre_sede)`,
          )
          .in("nro_osi", chunk)
          .order("fecha_emision", { ascending: false })
          .range(batchOffset, batchOffset + PAGE_SIZE - 1);
        if (chunkError) {
          console.error("Error fetching orphan batch details:", chunkError);
          return { error: chunkError.message };
        }
        if (chunkData) batchData.push(...(chunkData as Record<string, unknown>[]));
        if (!chunkData || chunkData.length < PAGE_SIZE) break;
        batchOffset += PAGE_SIZE;
      }
    }

    // 5. Fetch current visibility status for orphan nro_osi values (batched)
    const visMap = new Map<number, boolean>();
    for (let i = 0; i < orphanOsiNumbers.length; i += BATCH_SIZE) {
      const chunk = orphanOsiNumbers.slice(i, i + BATCH_SIZE);
      const { data: visData, error: visError } = await supabase
        .from("osi_visibilidad_cliente")
        .select("nro_osi, oculto")
        .in("nro_osi", chunk);
      if (visError) {
        console.error("Error fetching orphan visibility status:", visError);
        // Non-fatal: default to hidden (not visible)
      }
      for (const row of visData || []) {
        if (row.nro_osi != null) {
          visMap.set(row.nro_osi as number, !(row.oculto as boolean));
        }
      }
    }

    // 5b. Check which orphan companies actually have active sedes defined
    const empresaIds = Array.from(
      new Set(
        batchData
          .map((row) => row.id_empresa as number | null)
          .filter((id): id is number => id != null),
      ),
    );
    const empresasWithSedes = new Set<number>();
    for (let i = 0; i < empresaIds.length; i += BATCH_SIZE) {
      const chunk = empresaIds.slice(i, i + BATCH_SIZE);
      let sedeOffset = 0;
      while (true) {
        const { data: sedeRows, error: sedeError } = await supabase
          .from("empresa_sedes")
          .select("id_empresa")
          .eq("esta_activo", true)
          .in("id_empresa", chunk)
          .range(sedeOffset, sedeOffset + PAGE_SIZE - 1);
        if (sedeError) {
          console.error("Error fetching empresa_sedes availability:", sedeError);
          break;
        }
        for (const s of sedeRows || []) {
          if (s.id_empresa != null) empresasWithSedes.add(s.id_empresa as number);
        }
        if (!sedeRows || sedeRows.length < PAGE_SIZE) break;
        sedeOffset += PAGE_SIZE;
      }
    }

    // 6. Group by nro_osi
    const orphanMap = new Map<number, OrphanBatchSummary>();
    for (const row of batchData) {
      const nroOsi = row.nro_osi as number;
      if (nroOsi == null) continue;

      let parsedSnap: Record<string, unknown> | null = null;
      if (row.snapshot_contenido) {
        try {
          parsedSnap =
            typeof row.snapshot_contenido === "string"
              ? JSON.parse(row.snapshot_contenido)
              : (row.snapshot_contenido as Record<string, unknown>);
        } catch {
          // ignore parse errors
        }
      }

      const metadatos = parsedSnap?.metadatos as Record<string, unknown> | undefined;
      const rowIsLegacy =
        row.id_plantilla_certificado === 5 ||
        metadatos?.source === "bsd_edukairos_import";

      if (!orphanMap.has(nroOsi)) {
        const courseInfo = row.catalogo_servicios as unknown as { nombre: string } | null;
        const companyInfo = row.empresas as unknown as { razon_social: string } | null;
        const sedeInfo = row.empresa_sedes as unknown as { id: number; nombre_sede: string } | null;
        let courseNombre = courseInfo?.nombre || "";
        if (!courseNombre && parsedSnap) {
          const detalles = parsedSnap.certificado_detalles as Record<string, unknown> | undefined;
          const cursoSnap = parsedSnap.curso as Record<string, unknown> | undefined;
          courseNombre =
            (detalles?.title as string) ||
            (cursoSnap?.name as string) ||
            "N/A";
        }
        orphanMap.set(nroOsi, {
          nro_osi: nroOsi,
          course_name: courseNombre || "N/A",
          current_course_id: (row.id_curso as number) ?? null,
          fecha_emision: (row.fecha_emision as string) || "",
          participant_count: 0,
          company_name: companyInfo?.razon_social || "N/A",
          id_empresa: (row.id_empresa as number) ?? null,
          current_sede_id: sedeInfo?.id ?? null,
          current_sede_name: sedeInfo?.nombre_sede ?? null,
          empresa_has_sedes:
            row.id_empresa != null
              ? empresasWithSedes.has(row.id_empresa as number)
              : false,
          visible: visMap.get(nroOsi) ?? false,
          is_legacy: rowIsLegacy,
        });
      } else if (rowIsLegacy) {
        orphanMap.get(nroOsi)!.is_legacy = true;
      }

      orphanMap.get(nroOsi)!.participant_count++;
    }

    const orphans = Array.from(orphanMap.values()).sort(
      (a, b) =>
        new Date(b.fecha_emision).getTime() -
        new Date(a.fecha_emision).getTime(),
    );

    return { data: orphans };
  } catch (err) {
    console.error("Unexpected error in getOrphanCertificateBatches:", err);
    return { error: "Error inesperado" };
  }
}

/**
 * Fetches legacy certificates (id_plantilla_certificado = 5) whose nro_osi
 * exists in ejecucion_osi, plus grand totals for ALL legacy certificates and
 * their linked carnets across both orphan and OSI-linked groups.
 */
export async function getLegacyCertificatesWithOsi(): Promise<{
  data?: LegacyCertificatesOverview;
  error?: string;
}> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };

  try {
    const supabase = await createAdminClient();
    const PAGE_SIZE = 1000;
    const BATCH_SIZE = 200;

    // 1. Fetch all ejecucion_osi nro_osi_secuencial values (paginated)
    const ejecOsiSet = new Set<number>();
    let ejecOffset = 0;
    while (true) {
      const { data: ejecOsis, error: ejecError } = await supabase
        .from("ejecucion_osi")
        .select("nro_osi_secuencial")
        .range(ejecOffset, ejecOffset + PAGE_SIZE - 1);
      if (ejecError) {
        console.error("Error fetching ejecucion_osi for legacy overview:", ejecError);
        return { error: ejecError.message };
      }
      for (const row of ejecOsis || []) {
        const nro = parseInt(row.nro_osi_secuencial as string, 10);
        if (!isNaN(nro)) ejecOsiSet.add(nro);
      }
      if (!ejecOsis || ejecOsis.length < PAGE_SIZE) break;
      ejecOffset += PAGE_SIZE;
    }

    // 2. Fetch all legacy certificates (id_plantilla_certificado = 5, paginated)
    const legacyCerts: Record<string, unknown>[] = [];
    let certOffset = 0;
    while (true) {
      const { data: pageData, error: pageError } = await supabase
        .from("certificados")
        .select(
          `id, nro_osi, fecha_emision, id_curso, snapshot_contenido, id_empresa, id_sede,
           catalogo_servicios!left(nombre),
           empresas!left(razon_social),
           empresa_sedes!left(id, nombre_sede)`,
        )
        .eq("id_plantilla_certificado", 5)
        .order("fecha_emision", { ascending: false })
        .range(certOffset, certOffset + PAGE_SIZE - 1);
      if (pageError) {
        console.error("Error fetching legacy certificates:", pageError);
        return { error: pageError.message };
      }
      if (pageData) legacyCerts.push(...(pageData as Record<string, unknown>[]));
      if (!pageData || pageData.length < PAGE_SIZE) break;
      certOffset += PAGE_SIZE;
    }

    if (legacyCerts.length === 0) {
      return {
        data: {
          linkedBatches: [],
          linkedCertsCount: 0,
          linkedCarnetsCount: 0,
          orphanCertsCount: 0,
          orphanCarnetsCount: 0,
          totalAllLegacyCerts: 0,
          totalAllLegacyCarnets: 0,
        },
      };
    }

    // 3. Fetch linked carnets for all legacy certificates (chunked)
    const certIds = legacyCerts.map((c) => c.id as number).filter((id) => id != null);
    const carnetCertIdSet = new Set<number>();
    for (let i = 0; i < certIds.length; i += BATCH_SIZE) {
      const chunk = certIds.slice(i, i + BATCH_SIZE);
      let carnetOffset = 0;
      while (true) {
        const { data: carnetPage, error: carnetError } = await supabase
          .from("carnets")
          .select("id_certificado")
          .in("id_certificado", chunk)
          .range(carnetOffset, carnetOffset + PAGE_SIZE - 1);
        if (carnetError) {
          console.error("Error fetching legacy carnets:", carnetError);
          break;
        }
        for (const row of carnetPage || []) {
          if (row.id_certificado != null) {
            carnetCertIdSet.add(row.id_certificado as number);
          }
        }
        if (!carnetPage || carnetPage.length < PAGE_SIZE) break;
        carnetOffset += PAGE_SIZE;
      }
    }

    // 4. Separate orphan vs OSI-linked legacy certificates and group linked ones by nro_osi
    let linkedCertsCount = 0;
    let linkedCarnetsCount = 0;
    let orphanCertsCount = 0;
    let orphanCarnetsCount = 0;
    const linkedMap = new Map<number, LegacyLinkedBatchSummary>();

    for (const row of legacyCerts) {
      const certId = row.id as number;
      const nroOsi = row.nro_osi as number | null;
      const hasCarnet = carnetCertIdSet.has(certId);
      const isLinked = nroOsi != null && ejecOsiSet.has(nroOsi);

      if (!isLinked) {
        orphanCertsCount++;
        if (hasCarnet) orphanCarnetsCount++;
        continue;
      }

      linkedCertsCount++;
      if (hasCarnet) linkedCarnetsCount++;

      if (!linkedMap.has(nroOsi)) {
        const courseInfo = row.catalogo_servicios as unknown as { nombre: string } | null;
        const companyInfo = row.empresas as unknown as { razon_social: string } | null;
        const sedeInfo = row.empresa_sedes as unknown as { id: number; nombre_sede: string } | null;

        let courseNombre = courseInfo?.nombre || "";
        if (!courseNombre && row.snapshot_contenido) {
          try {
            const parsedSnap =
              typeof row.snapshot_contenido === "string"
                ? JSON.parse(row.snapshot_contenido)
                : (row.snapshot_contenido as Record<string, unknown>);
            const detalles = parsedSnap?.certificado_detalles as Record<string, unknown> | undefined;
            const cursoSnap = parsedSnap?.curso as Record<string, unknown> | undefined;
            courseNombre =
              (detalles?.title as string) ||
              (cursoSnap?.name as string) ||
              "N/A";
          } catch {
            courseNombre = "N/A";
          }
        }

        linkedMap.set(nroOsi, {
          nro_osi: nroOsi,
          course_name: courseNombre || "N/A",
          current_course_id: (row.id_curso as number) ?? null,
          fecha_emision: (row.fecha_emision as string) || "",
          participant_count: 0,
          carnet_count: 0,
          company_name: companyInfo?.razon_social || "N/A",
          id_empresa: (row.id_empresa as number) ?? null,
          current_sede_name: sedeInfo?.nombre_sede ?? null,
        });
      }

      const entry = linkedMap.get(nroOsi)!;
      entry.participant_count++;
      if (hasCarnet) entry.carnet_count++;
    }

    const linkedBatches = Array.from(linkedMap.values()).sort(
      (a, b) =>
        new Date(b.fecha_emision).getTime() -
        new Date(a.fecha_emision).getTime(),
    );

    return {
      data: {
        linkedBatches,
        linkedCertsCount,
        linkedCarnetsCount,
        orphanCertsCount,
        orphanCarnetsCount,
        totalAllLegacyCerts: linkedCertsCount + orphanCertsCount,
        totalAllLegacyCarnets: linkedCarnetsCount + orphanCarnetsCount,
      },
    };
  } catch (err) {
    console.error("Unexpected error in getLegacyCertificatesWithOsi:", err);
    return { error: "Error inesperado" };
  }
}

export async function setOrphanBatchVisibility(
  nroOsi: number,
  hidden: boolean,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(nroOsi) || nroOsi <= 0) {
    return { success: false, error: "Nro OSI inválido" };
  }
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  try {
    const updatedBy = staff.usuarioId;

    // Use admin client to bypass RLS on the control table.
    const admin = await createAdminClient();

    // Manual select-then-insert/update (safer than onConflict with partial
    // unique index).
    const { data: existing } = await admin
      .from("osi_visibilidad_cliente")
      .select("id")
      .eq("nro_osi", nroOsi)
      .maybeSingle();

    if (existing) {
      const { error } = await admin
        .from("osi_visibilidad_cliente")
        .update({
          oculto: hidden,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        })
        .eq("nro_osi", nroOsi);
      if (error) {
        console.error("Error updating orphan batch visibility:", error);
        return { success: false, error: "Error al actualizar la visibilidad" };
      }
    } else {
      const { error } = await admin
        .from("osi_visibilidad_cliente")
        .insert({
          nro_osi: nroOsi,
          osi_id: null,
          oculto: hidden,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        });
      if (error) {
        console.error("Error inserting orphan batch visibility:", error);
        return { success: false, error: "Error al actualizar la visibilidad" };
      }
    }

    return { success: true };
  } catch (err) {
    console.error("Unexpected error in setOrphanBatchVisibility:", err);
    return { success: false, error: "Error inesperado" };
  }
}

/**
 * Fetch active sedes for a given company, for the orphan-batch sede selector.
 */
export async function getSedesForEmpresa(
  empresaId: number,
): Promise<{ data?: EmpresaSedeOption[]; error?: string }> {
  if (!Number.isFinite(empresaId) || empresaId <= 0) {
    return { error: "ID de empresa inválido" };
  }
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();
    const { data, error } = await supabase
      .from("empresa_sedes")
      .select("id, nombre_sede")
      .eq("id_empresa", empresaId)
      .eq("esta_activo", true)
      .order("nombre_sede", { ascending: true });
    if (error) {
      console.error("Error fetching sedes for empresa:", error);
      return { error: error.message };
    }
    return { data: (data ?? []) as EmpresaSedeOption[] };
  } catch (err) {
    console.error("Unexpected error in getSedesForEmpresa:", err);
    return { error: "Error inesperado" };
  }
}

/**
 * Assign (or clear) a sede on all certificates in an orphan batch.
 * Updates `certificados.id_sede` for every row matching `nro_osi = nroOsi`.
 * Pass `sedeId = null` to clear the sede assignment.
 */
export async function assignSedeToOrphanBatch(
  nroOsi: number,
  sedeId: number | null,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(nroOsi) || nroOsi <= 0) {
    return { success: false, error: "Nro OSI inválido" };
  }
  if (sedeId !== null && (!Number.isFinite(sedeId) || sedeId <= 0)) {
    return { success: false, error: "ID de sede inválido" };
  }
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  try {
    const actorUserId = staff.authUserId;
    const admin = await createAdminClient();

    // Validate sede belongs to the company of the batch (if a sede is set).
    // We look up the first cert's id_empresa to know which company this
    // batch belongs to, then verify the sede is owned by that company.
    if (sedeId !== null) {
      const { data: certRow } = await admin
        .from("certificados")
        .select("id_empresa")
        .eq("nro_osi", nroOsi)
        .limit(1)
        .maybeSingle();
      const empresaId = certRow?.id_empresa as number | null;
      if (empresaId != null) {
        const { data: sedeRow } = await admin
          .from("empresa_sedes")
          .select("id")
          .eq("id", sedeId)
          .eq("id_empresa", empresaId)
          .eq("esta_activo", true)
          .maybeSingle();
        if (!sedeRow) {
          return { success: false, error: "La sede no pertenece a la empresa del lote" };
        }
      }
    }

    const { error } = await admin
      .from("certificados")
      .update({
        id_sede: sedeId,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      })
      .eq("nro_osi", nroOsi);

    if (error) {
      console.error("Error assigning sede to orphan batch:", error);
      return { success: false, error: "Error al asignar la sede" };
    }

    return { success: true };
  } catch (err) {
    console.error("Unexpected error in assignSedeToOrphanBatch:", err);
    return { success: false, error: "Error inesperado" };
  }
}

/**
 * Fetch catalog courses for the orphan-batch course selector.
 */
export async function getCatalogoCoursesForOrphanBatch(): Promise<{
  data?: CatalogoCourseOption[];
  error?: string;
}> {
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { error: staff.error };
  try {
    const supabase = await createAdminClient();
    const { data, error } = await supabase
      .from("catalogo_servicios")
      .select("id, nombre")
      .order("nombre", { ascending: true });
    if (error) {
      console.error("Error fetching catalogo_servicios:", error);
      return { error: error.message };
    }
    return { data: (data ?? []) as CatalogoCourseOption[] };
  } catch (err) {
    console.error("Unexpected error in getCatalogoCoursesForOrphanBatch:", err);
    return { error: "Error inesperado" };
  }
}

/**
 * Assign (or clear) a catalog course on all certificates (and linked carnets)
 * in an orphan batch. Updates `certificados.id_curso` for every row matching
 * `nro_osi = nroOsi` and syncs `carnets.id_curso` for their linked carnets.
 */
export async function assignCourseToOrphanBatch(
  nroOsi: number,
  courseId: number | null,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(nroOsi) || nroOsi <= 0) {
    return { success: false, error: "Nro OSI inválido" };
  }
  if (courseId !== null && (!Number.isFinite(courseId) || courseId <= 0)) {
    return { success: false, error: "ID de curso inválido" };
  }
  const staff = await requirePrismaStaff();
  if (!staff.ok) return { success: false, error: staff.error };
  try {
    const actorUserId = staff.authUserId;
    const admin = await createAdminClient();

    const { data: certRows, error: certUpdateError } = await admin
      .from("certificados")
      .update({
        id_curso: courseId,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      })
      .eq("nro_osi", nroOsi)
      .select("id");

    if (certUpdateError) {
      console.error("Error assigning course to orphan batch:", certUpdateError);
      return { success: false, error: "Error al asignar el curso" };
    }

    const certIds = (certRows || []).map((r) => r.id as number).filter(Boolean);
    if (certIds.length > 0) {
      const { error: carnetUpdateError } = await admin
        .from("carnets")
        .update({ id_curso: courseId })
        .in("id_certificado", certIds);
      if (carnetUpdateError) {
        console.warn("Non-fatal: failed syncing carnets.id_curso:", carnetUpdateError);
      }
    }

    return { success: true };
  } catch (err) {
    console.error("Unexpected error in assignCourseToOrphanBatch:", err);
    return { success: false, error: "Error inesperado" };
  }
}

// ─── Servicios Técnicos Reports (Client Portal) ───

export async function getClienteServiciosTecnicos(
  empresaId: number,
  filters?: ClienteServiciosTecnicosFilters,
): Promise<{ data: ClienteServicioTecnicoRow[]; error?: string }> {
  if (!(await verifyClienteEmpresa(empresaId))) {
    return { data: [], error: "No autorizado" };
  }

  try {
    const sessionCityId = await getSessionCityId();
    const sessionSedeIds = await getSessionSedeIds();
    const supabase = await createAdminClient();

    let query = supabase
      .from("st_portal_cliente_reportes")
      .select(
        "id, modulo, evaluacion_id, id_empresa, id_sede, id_ciudad, codigo_evaluacion, titulo, osi, sede_nombre, fecha_medicion, estado_evaluacion, is_legacy, pdf_updated_at, empresa_sedes!left(nombre_sede)",
      )
      .eq("id_empresa", empresaId)
      .eq("visible_cliente", true);

    if (sessionSedeIds && sessionSedeIds.length > 0) {
      query = query.in("id_sede", sessionSedeIds);
    } else if (sessionCityId) {
      query = query.eq("id_ciudad", sessionCityId);
    }

    if (filters?.modulo) {
      query = query.eq("modulo", filters.modulo);
    }
    if (filters?.sedeId) {
      query = query.eq("id_sede", filters.sedeId);
    }
    if (filters?.dateFrom) {
      query = query.gte("fecha_medicion", filters.dateFrom);
    }
    if (filters?.dateTo) {
      query = query.lte("fecha_medicion", filters.dateTo);
    }

    const { data, error } = await query
      .order("fecha_medicion", { ascending: false, nullsFirst: false })
      .order("pdf_updated_at", { ascending: false });

    if (error) {
      // Gracefully ignore missing-table errors so existing portals never break
      const msg = String(error.message || "").toLowerCase();
      if (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        msg.includes("st_portal_cliente_reportes")
      ) {
        return { data: [] };
      }
      console.error("[getClienteServiciosTecnicos] Error:", error);
      return { data: [], error: error.message };
    }

    interface PortalReporteDbRow {
      id: string;
      modulo: string;
      evaluacion_id: string | null;
      id_empresa: number;
      id_sede: number | null;
      id_ciudad: number | null;
      codigo_evaluacion: string | null;
      titulo: string | null;
      osi: string | null;
      sede_nombre: string | null;
      fecha_medicion: string | null;
      estado_evaluacion: string | null;
      is_legacy: boolean | null;
      pdf_updated_at: string;
      empresa_sedes?: { nombre_sede?: string } | null;
    }

    let rows: ClienteServicioTecnicoRow[] = ((data || []) as unknown as PortalReporteDbRow[]).map((r) => {
      const sedeInfo = r.empresa_sedes ?? null;
      return {
        id: String(r.id),
        modulo: r.modulo as ServicioTecnicoModulo,
        evaluacion_id: r.evaluacion_id ? String(r.evaluacion_id) : null,
        id_empresa: Number(r.id_empresa),
        id_sede: r.id_sede != null ? Number(r.id_sede) : null,
        id_ciudad: r.id_ciudad != null ? Number(r.id_ciudad) : null,
        codigo_evaluacion: r.codigo_evaluacion || "",
        titulo: r.titulo || "Informe Técnico",
        osi: r.osi || "",
        sede_nombre: r.sede_nombre || sedeInfo?.nombre_sede || "",
        fecha_medicion: r.fecha_medicion || null,
        estado_evaluacion: r.estado_evaluacion || "emitida",
        is_legacy: Boolean(r.is_legacy),
        pdf_updated_at: r.pdf_updated_at,
      };
    });

    if (filters?.searchTerm?.trim()) {
      const q = filters.searchTerm.trim().toLowerCase();
      rows = rows.filter(
        (row) =>
          row.titulo.toLowerCase().includes(q) ||
          row.osi.toLowerCase().includes(q) ||
          row.codigo_evaluacion.toLowerCase().includes(q) ||
          row.sede_nombre.toLowerCase().includes(q),
      );
    }

    return { data: rows };
  } catch (err) {
    console.warn("[getClienteServiciosTecnicos] Non-fatal error:", err);
    return { data: [] };
  }
}

// ─── Shared Pagination & Parsing Helpers ───

async function fetchAllPages<T>(
  buildPageQuery: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const results: T[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await buildPageQuery(offset, offset + pageSize - 1);
    if (error) {
      console.error("[cliente-portal] Paginated query error:", error.message || error);
      break;
    }
    if (!data || data.length === 0) break;
    results.push(...(data as T[]));
    if (data.length < pageSize) break;
    offset += pageSize;
  }
  return results;
}

function extractCourseName(
  catalogName: string | null | undefined,
  snapshotContenido: unknown,
): string {
  if (catalogName && catalogName.trim()) return catalogName.trim();
  if (snapshotContenido) {
    try {
      const snapshot =
        typeof snapshotContenido === "string"
          ? JSON.parse(snapshotContenido)
          : snapshotContenido;
      const candidate =
        snapshot?.certificado_detalles?.title || snapshot?.curso?.name || "";
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim();
      }
    } catch {
      // ignore malformed snapshot JSON
    }
  }
  return "Curso sin nombre";
}

function getCaracasTodayYmd(): string {
  // Venezuela is fixed UTC-4 (no daylight saving time)
  const caracasMs = Date.now() - 4 * 60 * 60 * 1000;
  return new Date(caracasMs).toISOString().slice(0, 10);
}

function ymdToUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function addDaysYmd(ymd: string, days: number): string {
  const ms = ymdToUtcMs(ymd) + days * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

const SHORT_MONTHS_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

function formatMonthLabelEs(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const mIdx = parseInt(mStr || "1", 10) - 1;
  return `${SHORT_MONTHS_ES[mIdx] || mStr} ${yStr}`;
}

// ─── Consolidated High-Performance Portal Query (Metrics + Batches in 1 RTT) ───

export async function getClientePortalQuery(
  empresaId: number,
  filters: ClienteCertificateFilters,
  page: number = 1,
  itemsPerPage: number = 10,
): Promise<{ data?: ClientePortalQueryResult; error?: string }> {
  const session = await getClienteSession();
  if (!session || session.empresa_id !== empresaId) {
    return { error: "No autorizado" };
  }

  const sessionCityId = session.id_ciudad ?? null;
  const sessionSedeIds = session.id_sede ?? null;
  const supabase = await createClient();
  const visibleOsiIds = await getVisibleOsiIds();

  const emptyResult: ClientePortalQueryResult = {
    metrics: {
      totalCertificates: 0,
      totalCarnets: 0,
      totalParticipants: 0,
      courseWithMostParticipants: null,
      certificatesByCourse: [],
    },
    batches: [],
    totalCount: 0,
  };

  if (visibleOsiIds.size === 0) {
    return { data: emptyResult };
  }

  const rawSearch = (filters.searchTerm || "").trim();
  const osiSearchMatch = rawSearch.match(/^(?:osi[\s#-]*)?(\d+)$/i);
  const searchedOsiNumber = osiSearchMatch ? parseInt(osiSearchMatch[1], 10) : null;

  const certSelectBase = `id, nro_osi, fecha_emision, id_curso, id_participante, id_ciudad, id_sede, snapshot_contenido,
    catalogo_servicios!left(id, nombre, emite_carnet),
    cat_ciudades!left(id, nombre_ciudad),
    empresa_sedes!left(id, nombre_sede)`;

  const applyCommonCertFilters = <Q extends {
    eq: (col: string, val: unknown) => Q;
    in: (col: string, vals: unknown[]) => Q;
    gte: (col: string, val: unknown) => Q;
    lte: (col: string, val: unknown) => Q;
    not: (col: string, op: string, val: unknown) => Q;
  }>(q: Q): Q => {
    let query = q
      .eq("id_empresa", empresaId)
      .eq("is_active", true)
      .not("nro_osi", "is", null);

    if (sessionSedeIds && sessionSedeIds.length > 0) {
      query = query.in("id_sede", sessionSedeIds);
    } else if (sessionCityId) {
      query = query.eq("id_ciudad", sessionCityId);
    }
    if (filters.sedeId) query = query.eq("id_sede", filters.sedeId);
    if (filters.cityId) query = query.eq("id_ciudad", filters.cityId);
    if (filters.courseId) query = query.eq("id_curso", filters.courseId);
    if (filters.stateId) query = query.eq("id_estado", filters.stateId);
    if (filters.dateFrom) query = query.gte("fecha_emision", filters.dateFrom);
    if (filters.dateTo) query = query.lte("fecha_emision", filters.dateTo);
    return query;
  };

  // Run certificate query (+ optional OSI-number match) and carnets query in parallel
  const fetchParticipantCerts = () =>
    fetchAllPages<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from("certificados")
        .select(
          rawSearch
            ? `${certSelectBase}, participantes_certificados!inner(nombre, cedula)`
            : certSelectBase,
        );
      q = applyCommonCertFilters(q);
      if (rawSearch) {
        q = q.or(
          `nombre.ilike.%${rawSearch}%,cedula.ilike.%${rawSearch}%`,
          { referencedTable: "participantes_certificados" },
        );
      }
      return q.order("fecha_emision", { ascending: false }).range(from, to);
    });

  const fetchOsiNumberCerts = () =>
    searchedOsiNumber != null && visibleOsiIds.has(searchedOsiNumber)
      ? fetchAllPages<Record<string, unknown>>((from, to) => {
          let q = supabase.from("certificados").select(certSelectBase);
          q = applyCommonCertFilters(q).eq("nro_osi", searchedOsiNumber);
          return q.order("fecha_emision", { ascending: false }).range(from, to);
        })
      : Promise.resolve([] as Record<string, unknown>[]);

  const fetchActiveCarnets = () =>
    fetchAllPages<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from("carnets")
        .select("id, id_certificado, certificados!inner(nro_osi, id_ciudad, id_sede, id_curso, fecha_emision, is_active)")
        .eq("id_empresa", empresaId)
        .eq("is_active", true)
        .eq("certificados.is_active", true);

      if (sessionSedeIds && sessionSedeIds.length > 0) {
        q = q.in("certificados.id_sede", sessionSedeIds);
      } else if (sessionCityId) {
        q = q.eq("certificados.id_ciudad", sessionCityId);
      }
      if (filters.sedeId) q = q.eq("certificados.id_sede", filters.sedeId);
      if (filters.cityId) q = q.eq("certificados.id_ciudad", filters.cityId);
      if (filters.courseId) q = q.eq("certificados.id_curso", filters.courseId);
      if (filters.dateFrom) q = q.gte("certificados.fecha_emision", filters.dateFrom);
      if (filters.dateTo) q = q.lte("certificados.fecha_emision", filters.dateTo);

      return q.range(from, to);
    });

  const [participantCertRows, osiCertRows, carnetRows] = await Promise.all([
    fetchParticipantCerts(),
    fetchOsiNumberCerts(),
    fetchActiveCarnets(),
  ]);

  // Union certificate rows (deduped by id) & restrict to visible OSIs
  const certRowMap = new Map<number, Record<string, unknown>>();
  for (const row of [...participantCertRows, ...osiCertRows]) {
    const id = row.id as number;
    const nroOsi = row.nro_osi as number | null;
    if (!id || nroOsi == null || !visibleOsiIds.has(nroOsi)) continue;
    if (!certRowMap.has(id)) certRowMap.set(id, row);
  }

  // Index active carnets by id_certificado (restricted to visible OSIs)
  const carnetCountByCertId = new Map<number, number>();
  let standaloneCarnetCount = 0;
  for (const c of carnetRows) {
    const certRel = c.certificados as unknown as { nro_osi?: number | null } | null;
    const nroOsi = certRel?.nro_osi ?? null;
    if (nroOsi == null || !visibleOsiIds.has(nroOsi)) continue;
    const certId = c.id_certificado as number | null;
    if (certId != null) {
      carnetCountByCertId.set(certId, (carnetCountByCertId.get(certId) || 0) + 1);
    } else if (!rawSearch) {
      standaloneCarnetCount++;
    }
  }

  // Apply type filter ("all" | "certificates" | "carnets")
  let workingRows = Array.from(certRowMap.values());
  if (filters.type === "carnets") {
    workingRows = workingRows.filter((r) => carnetCountByCertId.has(r.id as number));
  }

  if (workingRows.length === 0) {
    return { data: emptyResult };
  }

  // Single pass to compute exact metrics AND group batches by nro_osi
  const uniqueParticipants = new Set<number>();
  const courseMap = new Map<number, { name: string; count: number }>();
  const batchMap = new Map<number, ClienteBatchSummary>();
  let totalCarnetsMatched = 0;

  for (const row of workingRows) {
    const certId = row.id as number;
    const nroOsi = row.nro_osi as number;
    const pid = row.id_participante as number | null;
    if (pid != null) uniqueParticipants.add(pid);

    const certCarnets = carnetCountByCertId.get(certId) || 0;
    totalCarnetsMatched += certCarnets;

    const courseInfo = row.catalogo_servicios as unknown as {
      id: number;
      nombre: string;
      emite_carnet?: boolean;
    } | null;
    const courseName = extractCourseName(courseInfo?.nombre, row.snapshot_contenido);
    const courseKey = courseInfo?.id || (row.id_curso as number) || 0;
    if (courseKey) {
      const existingCourse = courseMap.get(courseKey);
      if (existingCourse) {
        existingCourse.count++;
      } else {
        courseMap.set(courseKey, { name: courseName, count: 1 });
      }
    }

    const cityInfo = row.cat_ciudades as unknown as { nombre_ciudad: string } | null;
    const sedeInfo = row.empresa_sedes as unknown as { nombre_sede: string } | null;

    if (!batchMap.has(nroOsi)) {
      batchMap.set(nroOsi, {
        nro_osi: nroOsi,
        course_name: courseName,
        fecha_emision: (row.fecha_emision as string) || "",
        participant_count: 0,
        certificate_ids: [],
        city_names: [],
        sede_names: [],
        carnet_count: 0,
        has_carnets: false,
      });
    }

    const batch = batchMap.get(nroOsi)!;
    batch.participant_count++;
    batch.certificate_ids.push(certId);
    batch.carnet_count = (batch.carnet_count || 0) + certCarnets;
    if (certCarnets > 0) {
      batch.has_carnets = true;
    }
    if (
      row.fecha_emision &&
      (!batch.fecha_emision || (row.fecha_emision as string) > batch.fecha_emision)
    ) {
      batch.fecha_emision = row.fecha_emision as string;
    }
    if (cityInfo?.nombre_ciudad && !batch.city_names.includes(cityInfo.nombre_ciudad)) {
      batch.city_names.push(cityInfo.nombre_ciudad);
    }
    if (sedeInfo?.nombre_sede && !batch.sede_names.includes(sedeInfo.nombre_sede)) {
      batch.sede_names.push(sedeInfo.nombre_sede);
    }
  }

  const certificatesByCourse = Array.from(courseMap.entries())
    .map(([courseId, info]) => ({
      courseId,
      courseName: info.name,
      count: info.count,
    }))
    .sort((a, b) => b.count - a.count);

  const courseWithMostParticipants = certificatesByCourse[0] || null;

  const allBatches = Array.from(batchMap.values()).sort(
    (a, b) =>
      new Date(b.fecha_emision || 0).getTime() -
      new Date(a.fecha_emision || 0).getTime(),
  );

  const totalCount = allBatches.length;
  const safePage = Math.max(1, page);
  const from = (safePage - 1) * itemsPerPage;
  const paginatedBatches = allBatches.slice(from, from + itemsPerPage);

  return {
    data: {
      metrics: {
        totalCertificates: workingRows.length,
        totalCarnets: totalCarnetsMatched + standaloneCarnetCount,
        totalParticipants: uniqueParticipants.size,
        courseWithMostParticipants,
        certificatesByCourse: certificatesByCourse.slice(0, 6),
      },
      batches: paginatedBatches,
      totalCount,
    },
  };
}

// ─── Anonymized Renewal / Expiration Radar (Zero Participant PII) ───

export async function getClienteUpcomingExpirations(
  empresaId: number,
): Promise<{ data?: ClienteExpirationSummary; error?: string }> {
  const session = await getClienteSession();
  if (!session || session.empresa_id !== empresaId) {
    return { error: "No autorizado" };
  }

  const todayYmd = getCaracasTodayYmd();
  const todayMs = ymdToUtcMs(todayYmd);
  const windowStartYmd = addDaysYmd(todayYmd, -90);
  const timelineEndYmd = addDaysYmd(todayYmd, 185);

  // Prepare 6-month lookahead timeline skeleton (current month + next 5 months)
  const [curYear, curMonth] = todayYmd.split("-").map(Number);
  const timelineMap = new Map<string, ClienteExpirationTimelinePoint>();
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(curYear, curMonth - 1 + i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    timelineMap.set(key, {
      monthKey: key,
      monthLabel: formatMonthLabelEs(key),
      certificados: 0,
      carnets: 0,
    });
  }

  const emptySummary: ClienteExpirationSummary = {
    expiredRecent: { certs: 0, carnets: 0 },
    urgent30: { certs: 0, carnets: 0 },
    soon60: { certs: 0, carnets: 0 },
    upcoming90: { certs: 0, carnets: 0 },
    totalAttentionCerts: 0,
    totalAttentionCarnets: 0,
    groups: [],
    monthlyTimeline: Array.from(timelineMap.values()),
  };

  const visibleOsiIds = await getVisibleOsiIds();
  if (visibleOsiIds.size === 0) {
    return { data: emptySummary };
  }

  const sessionCityId = session.id_ciudad ?? null;
  const sessionSedeIds = session.id_sede ?? null;
  const supabase = await createClient();

  // Fetch certificates and carnets in parallel — deliberately selecting ZERO
  // participant columns (no name, no cédula, no id_participante).
  const [certRows, carnetRows] = await Promise.all([
    fetchAllPages<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from("certificados")
        .select(
          `nro_osi, fecha_vencimiento, snapshot_contenido,
           catalogo_servicios!left(nombre),
           empresa_sedes!left(nombre_sede)`,
        )
        .eq("id_empresa", empresaId)
        .eq("is_active", true)
        .not("nro_osi", "is", null)
        .not("fecha_vencimiento", "is", null)
        .gte("fecha_vencimiento", windowStartYmd)
        .lte("fecha_vencimiento", timelineEndYmd);

      if (sessionSedeIds && sessionSedeIds.length > 0) q = q.in("id_sede", sessionSedeIds);
      else if (sessionCityId) q = q.eq("id_ciudad", sessionCityId);

      return q.range(from, to);
    }),
    fetchAllPages<Record<string, unknown>>((from, to) => {
      let q = supabase
        .from("carnets")
        .select(
          `fecha_vencimiento, titulo_curso,
           certificados!inner(nro_osi, id_ciudad, id_sede, is_active, snapshot_contenido, catalogo_servicios!left(nombre), empresa_sedes!left(nombre_sede))`,
        )
        .eq("id_empresa", empresaId)
        .eq("is_active", true)
        .eq("certificados.is_active", true)
        .not("fecha_vencimiento", "is", null)
        .gte("fecha_vencimiento", windowStartYmd)
        .lte("fecha_vencimiento", timelineEndYmd);

      if (sessionSedeIds && sessionSedeIds.length > 0) {
        q = q.in("certificados.id_sede", sessionSedeIds);
      } else if (sessionCityId) {
        q = q.eq("certificados.id_ciudad", sessionCityId);
      }

      return q.range(from, to);
    }),
  ]);

  const groupMap = new Map<string, ClienteExpirationGroup>();
  const summary = {
    expiredRecent: { certs: 0, carnets: 0 },
    urgent30: { certs: 0, carnets: 0 },
    soon60: { certs: 0, carnets: 0 },
    upcoming90: { certs: 0, carnets: 0 },
  };

  const classifyBucket = (diffDays: number): ExpirationBucket | null => {
    if (diffDays >= -90 && diffDays < 0) return "expired_recent";
    if (diffDays >= 0 && diffDays <= 30) return "urgent_30";
    if (diffDays > 30 && diffDays <= 60) return "soon_60";
    if (diffDays > 60 && diffDays <= 90) return "upcoming_90";
    return null;
  };

  const recordItem = (
    kind: "cert" | "carnet",
    rawDate: string | null | undefined,
    courseName: string,
    sedeName: string | null,
  ) => {
    if (!rawDate || rawDate.length < 10) return;
    const ymd = rawDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return;

    const monthKey = ymd.slice(0, 7);
    const diffDays = Math.round((ymdToUtcMs(ymd) - todayMs) / (24 * 60 * 60 * 1000));

    // Add to 6-month lookahead timeline if within future/current window
    const timelinePoint = timelineMap.get(monthKey);
    if (timelinePoint && diffDays >= 0) {
      if (kind === "cert") timelinePoint.certificados++;
      else timelinePoint.carnets++;
    }

    const bucket = classifyBucket(diffDays);
    if (!bucket) return;

    const bucketSummary =
      bucket === "expired_recent"
        ? summary.expiredRecent
        : bucket === "urgent_30"
          ? summary.urgent30
          : bucket === "soon_60"
            ? summary.soon60
            : summary.upcoming90;

    if (kind === "cert") bucketSummary.certs++;
    else bucketSummary.carnets++;

    const cleanSede = sedeName?.trim() || null;
    const key = `${bucket}::${courseName}::${cleanSede || ""}::${monthKey}`;
    const existing = groupMap.get(key);
    if (existing) {
      if (kind === "cert") existing.certificadosCount++;
      else existing.carnetsCount++;
      if (diffDays < existing.earliestDaysRemaining) {
        existing.earliestDaysRemaining = diffDays;
      }
    } else {
      groupMap.set(key, {
        id: key,
        courseName,
        sedeName: cleanSede,
        monthKey,
        monthLabel: formatMonthLabelEs(monthKey),
        bucket,
        certificadosCount: kind === "cert" ? 1 : 0,
        carnetsCount: kind === "carnet" ? 1 : 0,
        earliestDaysRemaining: diffDays,
      });
    }
  };

  for (const row of certRows) {
    const nroOsi = row.nro_osi as number | null;
    if (nroOsi == null || !visibleOsiIds.has(nroOsi)) continue;
    const courseInfo = row.catalogo_servicios as { nombre?: string } | null;
    const sedeInfo = row.empresa_sedes as { nombre_sede?: string } | null;
    const courseName = extractCourseName(courseInfo?.nombre, row.snapshot_contenido);
    recordItem("cert", row.fecha_vencimiento as string, courseName, sedeInfo?.nombre_sede ?? null);
  }

  for (const row of carnetRows) {
    const certRel = row.certificados as unknown as {
      nro_osi?: number | null;
      snapshot_contenido?: unknown;
      catalogo_servicios?: { nombre?: string } | null;
      empresa_sedes?: { nombre_sede?: string } | null;
    } | null;
    const nroOsi = certRel?.nro_osi ?? null;
    if (nroOsi == null || !visibleOsiIds.has(nroOsi)) continue;
    const courseName =
      certRel?.catalogo_servicios?.nombre?.trim() ||
      (row.titulo_curso as string | null)?.trim() ||
      extractCourseName(null, certRel?.snapshot_contenido);
    recordItem(
      "carnet",
      row.fecha_vencimiento as string,
      courseName,
      certRel?.empresa_sedes?.nombre_sede ?? null,
    );
  }

  const bucketRank: Record<ExpirationBucket, number> = {
    expired_recent: 0,
    urgent_30: 1,
    soon_60: 2,
    upcoming_90: 3,
  };

  const groups = Array.from(groupMap.values()).sort((a, b) => {
    const rankDiff = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (rankDiff !== 0) return rankDiff;
    if (a.earliestDaysRemaining !== b.earliestDaysRemaining) {
      return a.earliestDaysRemaining - b.earliestDaysRemaining;
    }
    return (
      b.certificadosCount +
      b.carnetsCount -
      (a.certificadosCount + a.carnetsCount)
    );
  });

  return {
    data: {
      ...summary,
      totalAttentionCerts:
        summary.expiredRecent.certs +
        summary.urgent30.certs +
        summary.soon60.certs +
        summary.upcoming90.certs,
      totalAttentionCarnets:
        summary.expiredRecent.carnets +
        summary.urgent30.carnets +
        summary.soon60.carnets +
        summary.upcoming90.carnets,
      groups,
      monthlyTimeline: Array.from(timelineMap.values()),
    },
  };
}
