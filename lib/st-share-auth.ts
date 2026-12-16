import crypto from "crypto";
import { cookies } from "next/headers";

function getShareSecret(): string {
  return (
    process.env.ST_SHARE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "st-share-fallback-secret"
  );
}

export function getShareCookieName(token: string): string {
  const shortHash = crypto
    .createHash("sha256")
    .update(token)
    .digest("hex")
    .slice(0, 12);
  return `st_share_${shortHash}`;
}

export function signShareUnlockCookie(token: string, expiresMs: number): string {
  const payload = `${token}.${expiresMs}`;
  const sig = crypto
    .createHmac("sha256", getShareSecret())
    .update(payload)
    .digest("base64url");
  return `${expiresMs}.${sig}`;
}

export async function isShareTokenUnlocked(token: string): Promise<boolean> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(getShareCookieName(token))?.value;
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 2) return false;
  const [expiresStr, sig] = parts;
  const expiresMs = Number(expiresStr);
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) return false;

  const expected = crypto
    .createHmac("sha256", getShareSecret())
    .update(`${token}.${expiresMs}`)
    .digest("base64url");

  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}
