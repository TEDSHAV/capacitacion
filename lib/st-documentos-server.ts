import crypto from "crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getStB2Storage, ST_STORAGE_BUCKET } from "@/lib/b2-storage-client";
import {
  getFileExtension,
  inferMimeType,
  sanitizeStorageFilename,
} from "@/lib/st-documentos-utils";

export const ST_DOCUMENTOS_PREFIX = "st-documentos/";

/** Default short-lived signed URL duration for authenticated downloads/previews (15 min). */
export const ST_DOWNLOAD_URL_EXPIRY_SECONDS = 15 * 60;

/** Default presigned PUT URL duration for direct browser uploads (30 min). */
export const ST_UPLOAD_URL_EXPIRY_SECONDS = 30 * 60;

/** Minimum image size (bytes) before attempting sharp compression. */
const IMAGE_OPTIMIZATION_MIN_BYTES = 150 * 1024; // 150 KB

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function generateShareToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function buildStContentAddressedKey(
  sha256: string,
  filename: string,
): string {
  const ext = getFileExtension(filename);
  const safeExt = ext ? `.${ext.replace(/[^a-z0-9]/g, "")}` : "";
  return `${ST_DOCUMENTOS_PREFIX}blobs/${sha256.slice(0, 2)}/${sha256}${safeExt}`;
}

export function buildStDirectUploadKey(
  empresaId: number,
  filename: string,
): string {
  const uid = crypto.randomUUID();
  const safeName = sanitizeStorageFilename(filename) || "archivo";
  return `${ST_DOCUMENTOS_PREFIX}emp-${empresaId}/${uid}-${safeName}`;
}

/**
 * Compress large raster images (JPEG/PNG/WebP) with sharp to save storage space.
 * Only replaces the original buffer if the optimized version is smaller.
 */
export async function optimizeStImageIfApplicable(
  buffer: Buffer,
  mimeType: string,
  filename: string,
): Promise<{
  buffer: Buffer;
  mimeType: string;
  filename: string;
  optimized: boolean;
}> {
  const lowerMime = (mimeType || "").toLowerCase();
  const isOptimizableImage =
    buffer.length >= IMAGE_OPTIMIZATION_MIN_BYTES &&
    (lowerMime === "image/jpeg" ||
      lowerMime === "image/jpg" ||
      lowerMime === "image/png" ||
      lowerMime === "image/webp");

  if (!isOptimizableImage) {
    return { buffer, mimeType, filename, optimized: false };
  }

  try {
    const sharp = (await import("sharp")).default;
    const pipeline = sharp(buffer)
      .rotate()
      .resize({
        width: 2000,
        height: 2000,
        fit: "inside",
        withoutEnlargement: true,
      });

    let outBuffer: Buffer;
    let outMime = lowerMime;

    if (lowerMime === "image/png") {
      outBuffer = await pipeline
        .png({ compressionLevel: 9, palette: true, quality: 82 })
        .toBuffer();
    } else if (lowerMime === "image/webp") {
      outBuffer = await pipeline.webp({ quality: 80 }).toBuffer();
    } else {
      outBuffer = await pipeline
        .jpeg({ quality: 80, mozjpeg: true })
        .toBuffer();
      outMime = "image/jpeg";
    }

    if (outBuffer.length < buffer.length * 0.95) {
      return {
        buffer: outBuffer,
        mimeType: outMime,
        filename,
        optimized: true,
      };
    }
  } catch (err) {
    console.warn("[st-documentos] Image optimization skipped:", err);
  }

  return { buffer, mimeType, filename, optimized: false };
}

export async function uploadStBufferToB2(params: {
  buffer: Buffer;
  key: string;
  contentType: string;
  bucket?: string;
}): Promise<{ bucket: string; key: string }> {
  const bucket = params.bucket || ST_STORAGE_BUCKET;
  const stClient = getStB2Storage();

  await stClient.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: params.key,
      Body: params.buffer,
      ContentType: params.contentType,
    }),
  );

  return { bucket, key: params.key };
}

export async function getStPresignedUploadUrl(params: {
  key: string;
  contentType: string;
  bucket?: string;
  expiresInSeconds?: number;
}): Promise<{ url: string; bucket: string; key: string }> {
  const bucket = params.bucket || ST_STORAGE_BUCKET;
  const stClient = getStB2Storage();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: params.key,
    ContentType: params.contentType,
  });

  const url = await getSignedUrl(stClient, command, {
    expiresIn: params.expiresInSeconds ?? ST_UPLOAD_URL_EXPIRY_SECONDS,
  });

  return { url, bucket, key: params.key };
}

export async function getStPresignedDownloadUrl(params: {
  bucket?: string;
  key: string;
  filename: string;
  mimeType?: string;
  inline?: boolean;
  expiresInSeconds?: number;
}): Promise<string> {
  const bucket = params.bucket || ST_STORAGE_BUCKET;
  const stClient = getStB2Storage();
  const safeName = sanitizeStorageFilename(params.filename) || "documento";
  const disposition = params.inline ? "inline" : "attachment";
  const contentType = inferMimeType(params.filename, params.mimeType);

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: params.key,
    ResponseContentType: contentType,
    ResponseContentDisposition: `${disposition}; filename="${safeName}"`,
  });

  return getSignedUrl(stClient, command, {
    expiresIn: params.expiresInSeconds ?? ST_DOWNLOAD_URL_EXPIRY_SECONDS,
  });
}

export async function readStObjectBuffer(
  bucket: string,
  key: string,
): Promise<Buffer> {
  const stClient = getStB2Storage();
  const res = await stClient.send(
    new GetObjectCommand({
      Bucket: bucket || ST_STORAGE_BUCKET,
      Key: key,
    }),
  );

  if (!res.Body) {
    throw new Error("Archivo no encontrado en almacenamiento");
  }

  const chunks: Uint8Array[] = [];
  for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
