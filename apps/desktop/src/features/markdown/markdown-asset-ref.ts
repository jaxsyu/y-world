export type MarkdownAssetClass = "remote" | "data" | "local" | "invalid";

export function classifyMarkdownAsset(src: string): MarkdownAssetClass {
  const normalized = unwrapMarkdownRef(src);
  if (!normalized) {
    return "invalid";
  }
  const lower = normalized.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) {
    return "invalid";
  }
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("//")
  ) {
    return "remote";
  }
  if (lower.startsWith("data:image/")) {
    return "data";
  }
  if (lower.startsWith("data:")) {
    return "invalid";
  }
  return "local";
}

export function passthroughAssetUrl(src: string): string | null {
  const normalized = unwrapMarkdownRef(src);
  if (!normalized) {
    return null;
  }
  const kind = classifyMarkdownAsset(normalized);
  if (kind === "remote") {
    return normalized.startsWith("//") ? `https:${normalized}` : normalized;
  }
  if (kind === "data") {
    return normalized;
  }
  return null;
}

export function imageErrorDataUrl(message: string): string {
  const text = message
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="72"><rect width="100%" height="100%" fill="#f6f1ea"/><text x="16" y="42" font-family="sans-serif" font-size="14" fill="#8a3b2c">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function readSingleImgSrc(value: string): string | null {
  const match = /^\s*<img\b([^>]*)\/?>\s*$/i.exec(value);
  if (!match) {
    return null;
  }
  return readHtmlAttr(match[1], "src");
}

function unwrapMarkdownRef(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes("\0") ||
    trimmed.includes("\n") ||
    trimmed.includes("\r")
  ) {
    return null;
  }
  const unwrapped =
    trimmed.startsWith("<") && trimmed.endsWith(">") && trimmed.length >= 2
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  return unwrapped || null;
}

function readHtmlAttr(source: string, name: string): string | null {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  );
  const match = pattern.exec(source);
  if (!match) {
    return null;
  }
  return match[1] ?? match[2] ?? match[3] ?? null;
}
