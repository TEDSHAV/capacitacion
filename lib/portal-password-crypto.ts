import crypto from "node:crypto";

const VAULT_VERSION = "v1";
const HKDF_SALT = "sha-prisma-cliente-credenciales-v1";
const HKDF_INFO = "aes-256-gcm-password-vault";
const SCRYPT_PREFIX = "scrypt$";
const SCRYPT_KEYLEN = 64;

function deriveVaultKey(secretOverride?: string): Buffer {
  const rawSecret =
    process.env.PORTAL_CREDENTIALS_ENCRYPTION_KEY?.trim() ||
    secretOverride?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!rawSecret) {
    throw new Error(
      "Missing PORTAL_CREDENTIALS_ENCRYPTION_KEY (or SUPABASE_SERVICE_ROLE_KEY) for portal credential encryption.",
    );
  }

  return Buffer.from(
    crypto.hkdfSync("sha256", rawSecret, HKDF_SALT, HKDF_INFO, 32),
  );
}

/**
 * Encrypt a client portal password using AES-256-GCM with a domain-separated
 * HKDF key. Output format: `v1.<iv_b64url>.<tag_b64url>.<ciphertext_b64url>`.
 */
export function encryptPortalPassword(
  plaintext: string,
  secretOverride?: string,
): string {
  const key = deriveVaultKey(secretOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: 16,
  });
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    VAULT_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

/**
 * Decrypt an AES-256-GCM encrypted client portal password.
 * Returns null if the payload is missing, malformed, or fails authentication.
 */
export function decryptPortalPassword(
  encryptedPayload: string | null | undefined,
  secretOverride?: string,
): string | null {
  if (!encryptedPayload) return null;
  try {
    const parts = encryptedPayload.split(".");
    if (parts.length !== 4 || parts[0] !== VAULT_VERSION) return null;

    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;

    const key = deriveVaultKey(secretOverride);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: 16,
    });
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Memory-hard salted password hash using Node built-in `crypto.scrypt`.
 * Format: `scrypt$<salt_b64url>$<derived_b64url>`.
 */
export async function hashScryptPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: 16384, r: 8, p: 1 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
  return `${SCRYPT_PREFIX}${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export function isScryptHash(hash: string): boolean {
  return typeof hash === "string" && hash.startsWith(SCRYPT_PREFIX);
}

export async function verifyScryptPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  try {
    if (!isScryptHash(storedHash)) return false;
    const body = storedHash.slice(SCRYPT_PREFIX.length);
    const [saltB64, expectedB64] = body.split("$");
    if (!saltB64 || !expectedB64) return false;

    const salt = Buffer.from(saltB64, "base64url");
    const expected = Buffer.from(expectedB64, "base64url");
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        password,
        salt,
        expected.length,
        { N: 16384, r: 8, p: 1 },
        (err, key) => (err ? reject(err) : resolve(key)),
      );
    });

    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Generate a 12-character alphanumeric URL-safe QR token (72 bits of entropy),
 * matching the Postgres default on `cliente_credenciales.qr_token`.
 */
export function generatePortalQrToken(): string {
  return crypto
    .randomBytes(9)
    .toString("base64")
    .replace(/\+/g, "x")
    .replace(/\//g, "y")
    .replace(/=/g, "z");
}
