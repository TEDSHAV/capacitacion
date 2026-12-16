export type StFileCategory =
  | "pdf"
  | "image"
  | "spreadsheet"
  | "document"
  | "presentation"
  | "archive"
  | "other";

const MONTH_NAMES_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const MONTH_SHORT_ES = [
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

export function isValidMesServicio(mes?: string | null): mes is string {
  return Boolean(mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes.trim()));
}

export function formatMesServicioLabel(
  mes?: string | null,
  short = false,
): string {
  if (!isValidMesServicio(mes)) return "";
  const [yearStr, monthStr] = mes.trim().split("-");
  const idx = Number(monthStr) - 1;
  const label = short ? MONTH_SHORT_ES[idx] : MONTH_NAMES_ES[idx];
  return label ? `${label} ${yearStr}` : mes;
}

export function isMonthFolderName(name?: string | null): string | null {
  if (!name) return null;
  const match = name.trim().match(/^(\d{4}-(0[1-9]|1[0-2]))(\b|\s|—|-|_)/);
  return match ? match[1] : null;
}

export function formatFileSize(bytes: number | null | undefined): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(n) / Math.log(1024)),
    units.length - 1,
  );
  const value = n / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function getFileExtension(filename: string): string {
  const clean = filename.trim();
  const idx = clean.lastIndexOf(".");
  if (idx <= 0 || idx === clean.length - 1) return "";
  return clean.slice(idx + 1).toLowerCase();
}

export function getFileCategory(
  mimeType?: string | null,
  filename?: string | null,
): StFileCategory {
  const mime = (mimeType || "").toLowerCase();
  const ext = getFileExtension(filename || "");

  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (
    mime.startsWith("image/") ||
    ["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "heic", "heif"].includes(ext)
  ) {
    return "image";
  }
  if (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime === "text/csv" ||
    ["xls", "xlsx", "xlsm", "csv", "ods"].includes(ext)
  ) {
    return "spreadsheet";
  }
  if (
    mime.includes("presentation") ||
    mime.includes("powerpoint") ||
    ["ppt", "pptx", "odp"].includes(ext)
  ) {
    return "presentation";
  }
  if (
    mime.includes("wordprocessingml") ||
    mime.includes("msword") ||
    mime === "text/plain" ||
    ["doc", "docx", "rtf", "odt", "txt"].includes(ext)
  ) {
    return "document";
  }
  if (
    mime.includes("zip") ||
    mime.includes("rar") ||
    mime.includes("7z") ||
    ["zip", "rar", "7z", "tar", "gz"].includes(ext)
  ) {
    return "archive";
  }
  return "other";
}

export function isInlinePreviewable(
  mimeType?: string | null,
  filename?: string | null,
): boolean {
  const cat = getFileCategory(mimeType, filename);
  return cat === "pdf" || cat === "image";
}

export function sanitizeStorageFilename(filename: string): string {
  return filename
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._\- ]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120);
}

export function inferMimeType(filename: string, fallback?: string): string {
  if (fallback && fallback !== "application/octet-stream") return fallback;
  const ext = getFileExtension(filename);
  const map: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    svg: "image/svg+xml",
    heic: "image/heic",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
    csv: "text/csv",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    zip: "application/zip",
    txt: "text/plain",
  };
  return map[ext] || fallback || "application/octet-stream";
}
