import { joinFrontMatter } from "./markdown-front-matter";

/** Minimal MD → HTML for export; strips script tags and on* attributes. */
export function markdownToExportHtml(
  body: string,
  frontMatter: string | null,
  title: string,
): string {
  const md = joinFrontMatter(frontMatter, body);
  let html = md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
  html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
  html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\n\n/g, "</p><p>");
  html = `<p>${html}</p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>${escapeAttr(
    title,
  )}</title></head><body>${html}</body></html>`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

export function markdownExportFilename(displayName: string, ext: "md" | "html"): string {
  const base = displayName.replace(/\.[^.]+$/, "") || "document";
  return `${base}.${ext}`;
}