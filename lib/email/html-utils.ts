/**
 * Helpers for converting between plain text and rich HTML email bodies.
 */

export function isHtmlContent(value: string): boolean {
  return /<[a-z][\s\S]*>/i.test(value);
}

/**
 * Convert a legacy plain-text template (with \n line breaks) to simple <p> HTML
 * so TipTap loads it with proper paragraphs and line breaks.
 */
export function plainTextToHtml(text: string): string {
  if (!text) return "<p></p>";
  if (isHtmlContent(text)) return text;

  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  return text
    .split(/\r?\n\r?\n/)
    .map((para) => {
      const lines = para.split(/\r?\n/).map(esc).join("<br>");
      return `<p>${lines}</p>`;
    })
    .join("");
}

/**
 * Convert HTML email content into clean plain text (for SMTP text fallback,
 * WhatsApp sharing, and clipboard copy).
 */
export function htmlToPlainText(html: string): string {
  if (!html) return "";
  if (!isHtmlContent(html)) return html;

  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<t[dh][^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Wrap rich HTML body from TipTap in a clean, email-client-safe HTML document
 * with inline-friendly styles for tables, lists, headings, and blockquotes.
 */
export function wrapEmailHtml(bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: Arial, sans-serif; font-size: 14px; line-height: 1.55; color: #1e293b; }
  h2 { font-size: 18px; margin: 14px 0 6px; color: #0f172a; }
  h3 { font-size: 15px; margin: 12px 0 4px; color: #0f172a; }
  p { margin: 0 0 8px; }
  ul { padding-left: 20px; margin: 6px 0; }
  ol { padding-left: 20px; margin: 6px 0; }
  blockquote { border-left: 4px solid #0d9488; padding-left: 12px; margin: 8px 0; color: #475569; font-style: italic; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background-color: #f1f5f9; font-weight: 600; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}
