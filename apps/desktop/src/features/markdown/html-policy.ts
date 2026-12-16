import {
  classifyMarkdownAsset,
  passthroughAssetUrl,
} from "@/features/markdown/markdown-asset-ref";

const INLINE_TAGS = new Set(["span", "mark", "u", "sub", "sup", "kbd"]);

const ALLOWED_TAGS = new Set([
  ...INLINE_TAGS,
  "div",
  "details",
  "summary",
  "video",
  "audio",
  "iframe",
  "img",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "b",
  "i",
  "br",
]);

const VOID_TAGS = new Set([
  "img",
  "br",
  "wbr",
  "hr",
  "source",
  "track",
  "area",
  "col",
  "embed",
]);

const STYLE_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "border",
  "border-color",
  "border-style",
  "border-width",
  "border-radius",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "width",
  "height",
  "max-width",
  "max-height",
  "font-weight",
  "text-align",
  "text-decoration",
  "text-decoration-line",
]);

export type InlineTagName = "span" | "mark" | "u" | "sub" | "sup" | "kbd";

export type InlineHtmlTag =
  | { role: "open"; tag: InlineTagName; style: string }
  | { role: "close"; tag: InlineTagName }
  | { role: "unsafe" };

export interface SafeHtmlMedia {
  element: HTMLImageElement | HTMLVideoElement | HTMLAudioElement;
  src: string;
}

export interface SafeHtmlView {
  fragment: DocumentFragment;
  media: SafeHtmlMedia[];
}

interface StyleResult {
  css: string;
  dangerous: boolean;
}

export function sanitizeStyleDeclarations(style: string): StyleResult {
  let dangerous = false;
  const kept: string[] = [];
  for (const part of style.split(";")) {
    const piece = part.trim();
    if (!piece) {
      continue;
    }
    const splitAt = piece.indexOf(":");
    if (splitAt <= 0) {
      dangerous = true;
      continue;
    }
    const prop = piece.slice(0, splitAt).trim().toLowerCase();
    const value = piece.slice(splitAt + 1).trim();
    if (
      !STYLE_PROPS.has(prop) ||
      /url\s*\(|expression\s*\(|@import|javascript:|vbscript:|-moz-binding|behavior\s*:/i.test(
        value,
      )
    ) {
      dangerous = true;
      continue;
    }
    kept.push(`${prop}: ${value}`);
  }
  return { css: kept.join("; "), dangerous };
}

export function readInlineHtmlTag(value: string): InlineHtmlTag | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("\n") || trimmed.includes("\r")) {
    return null;
  }
  const close = /^<\/([a-zA-Z][a-zA-Z0-9]*)>$/.exec(trimmed);
  if (close) {
    const tag = close[1].toLowerCase();
    return isInlineTag(tag) ? { role: "close", tag } : null;
  }
  const open = /^<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>$/.exec(trimmed);
  if (!open || trimmed.endsWith("/>")) {
    return null;
  }
  const tag = open[1].toLowerCase();
  if (!isInlineTag(tag)) {
    return null;
  }
  const attrs = readAttributes(open[2]);
  let style = "";
  for (const attr of attrs) {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on") || name === "srcdoc" || name === "formaction") {
      return { role: "unsafe" };
    }
    if (name === "style") {
      const sanitized = sanitizeStyleDeclarations(attr.value);
      if (sanitized.dangerous) {
        return { role: "unsafe" };
      }
      style = sanitized.css;
      continue;
    }
    if (name !== "class" && name !== "title") {
      return { role: "unsafe" };
    }
  }
  return { role: "open", tag, style };
}

export function buildSafeHtml(
  value: string,
  preview = false,
): SafeHtmlView | null {
  if (!isCompleteFragment(value, preview) || hasActiveContent(value)) {
    return null;
  }
  // The inert template prevents requests from untrusted media during inspection.
  let root: ParentNode;
  if (preview) {
    const template = document.createElement("template");
    template.innerHTML = value;
    for (const el of template.content.querySelectorAll("*")) {
      const style = el.getAttribute("style") ?? "";
      if (
        sanitizeStyleDeclarations(style).dangerous ||
        /[\\{}@]|\/\*|image-set\s*\(/i.test(style)
      )
        return null;
      for (const attr of el.attributes) {
        if (
          /^(href|xlink:href|srcset|poster|action|background)$/i.test(attr.name)
        )
          return null;
      }
      const src = el.getAttribute("src")?.trim();
      if (
        src &&
        (!/^(img|iframe|audio|video)$/i.test(el.tagName) ||
          (/^[a-z][\w+.-]*:/i.test(src) &&
            !/^(https?:\/\/|file:\/\/|data:image\/)/i.test(src)) ||
          /[\r\n\t]/.test(src))
      )
        return null;
    }
    root = template.content;
  } else {
    root = new DOMParser().parseFromString(value, "text/html").body;
  }
  const media: SafeHtmlMedia[] = [];
  const fragment = document.createDocumentFragment();
  try {
    for (const child of root.childNodes) {
      fragment.append(rebuildNode(child, media, preview));
    }
  } catch (error) {
    if (error instanceof RejectHtml) {
      return null;
    }
    throw error;
  }
  if (!fragment.childNodes.length) {
    return null;
  }
  return { fragment, media };
}

function hasActiveContent(value: string): boolean {
  if (/<\s*script\b/i.test(value) || /<\s*\/\s*script\b/i.test(value)) {
    return true;
  }
  if (/\son[a-z]+\s*=/i.test(value)) {
    return true;
  }
  const withoutStyle = value.replace(
    /\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    "",
  );
  return (
    /javascript\s*:/i.test(withoutStyle) || /vbscript\s*:/i.test(withoutStyle)
  );
}

function isInlineTag(tag: string): tag is InlineTagName {
  return INLINE_TAGS.has(tag);
}

class RejectHtml extends Error {}

function isCompleteFragment(value: string, strict: boolean): boolean {
  const tags = scanTags(value);
  if (!tags?.length) {
    return false;
  }
  const stack: string[] = [];
  for (const tag of tags) {
    if (strict && !ALLOWED_TAGS.has(tag.name)) return false;
    if (tag.closing) {
      if (VOID_TAGS.has(tag.name) || stack.at(-1) !== tag.name) {
        return false;
      }
      stack.pop();
      continue;
    }
    if (!tag.selfClosing) {
      stack.push(tag.name);
    }
  }
  return stack.length === 0;
}

export function scanTags(
  value: string,
): { name: string; closing: boolean; selfClosing: boolean }[] | null {
  const tags: { name: string; closing: boolean; selfClosing: boolean }[] = [];
  let index = 0;
  while (index < value.length) {
    const start = value.indexOf("<", index);
    if (start < 0) {
      break;
    }
    if (value.startsWith("<!--", start)) {
      const end = value.indexOf("-->", start + 4);
      if (end < 0) {
        return null;
      }
      index = end + 3;
      continue;
    }
    if (value.startsWith("<!", start) || value.startsWith("<?", start)) {
      return null;
    }
    const end = findTagEnd(value, start);
    if (end < 0) {
      return null;
    }
    const raw = value.slice(start, end + 1);
    const match = /^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw);
    if (!match) {
      return null;
    }
    const name = match[1].toLowerCase();
    tags.push({
      name,
      closing: raw.startsWith("</"),
      selfClosing: raw.endsWith("/>") || VOID_TAGS.has(name),
    });
    index = end + 1;
  }
  return tags;
}

function findTagEnd(value: string, start: number): number {
  let quote: string | null = null;
  for (let index = start + 1; index < value.length; index += 1) {
    const ch = value[index];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">") {
      return index;
    }
  }
  return -1;
}

function readAttributes(source: string): { name: string; value: string }[] {
  const attrs: { name: string; value: string }[] = [];
  const pattern =
    /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of source.matchAll(pattern)) {
    if (match[1].startsWith("/") || match[1] === ">") {
      continue;
    }
    attrs.push({
      name: match[1],
      value: match[2] ?? match[3] ?? match[4] ?? "",
    });
  }
  return attrs;
}

function rebuildNode(
  node: Node,
  media: SafeHtmlMedia[],
  preview: boolean,
): Node {
  if (node.nodeType === Node.TEXT_NODE) {
    return document.createTextNode(node.textContent ?? "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE || !(node instanceof Element)) {
    throw new RejectHtml();
  }
  const tag = node.tagName.toLowerCase();
  if (!ALLOWED_TAGS.has(tag)) {
    throw new RejectHtml();
  }
  for (const attr of node.attributes) {
    const name = attr.name.toLowerCase();
    if (
      name.startsWith("on") ||
      name === "srcdoc" ||
      name === "formaction" ||
      name === "xmlns"
    ) {
      throw new RejectHtml();
    }
  }
  const el = document.createElement(tag);
  copyCommonAttributes(node, el);
  if (tag === "img" || tag === "video" || tag === "audio") {
    copyMedia(node, el as HTMLImageElement, tag, media, preview);
  } else if (tag === "td" || tag === "th") {
    copyCell(node, el);
  } else if (tag === "col" || tag === "colgroup") {
    const span = numericAttr(node.getAttribute("span"));
    if (span) {
      el.setAttribute("span", span);
    }
  } else if (tag === "iframe") {
    copyIframe(node, el as HTMLIFrameElement);
  } else if (tag === "details" && node.hasAttribute("open")) {
    el.setAttribute("open", "");
  }
  if (tag !== "br" && tag !== "img") {
    for (const child of node.childNodes) {
      el.append(rebuildNode(child, media, preview));
    }
  }
  return el;
}

function copyCommonAttributes(source: Element, target: HTMLElement) {
  const className = source.getAttribute("class");
  if (className && /^[-_a-zA-Z0-9\s]+$/.test(className)) {
    target.className = className
      .split(/\s+/)
      .filter((name) => name && !name.startsWith("yw-"))
      .join(" ");
  }
  const title = source.getAttribute("title");
  if (title) {
    target.title = title;
  }
  const style = source.getAttribute("style");
  if (style) {
    const sanitized = sanitizeStyleDeclarations(style);
    if (sanitized.css) {
      target.setAttribute("style", sanitized.css);
    }
  }
  const width = numericAttr(source.getAttribute("width"));
  const height = numericAttr(source.getAttribute("height"));
  if (width) {
    target.setAttribute("width", width);
  }
  if (height) {
    target.setAttribute("height", height);
  }
}

function copyMedia(
  source: Element,
  target: HTMLImageElement | HTMLVideoElement | HTMLAudioElement,
  tag: "img" | "video" | "audio",
  media: SafeHtmlMedia[],
  defer: boolean,
) {
  const src = source.getAttribute("src");
  if (src) {
    if (!mediaSourceAllowed(tag, src)) {
      throw new RejectHtml();
    }
    const direct = directMediaUrl(tag, src);
    if (direct && !defer) {
      target.src = direct;
    } else {
      media.push({ element: target, src });
    }
  }
  if (tag === "img") {
    const alt = source.getAttribute("alt");
    if (alt != null) {
      target.setAttribute("alt", alt);
    }
    return;
  }
  for (const name of ["controls", "loop", "muted"] as const) {
    if (source.hasAttribute(name)) {
      target.setAttribute(name, "");
    }
  }
  const preload = source.getAttribute("preload")?.toLowerCase();
  if (preload === "none" || preload === "metadata" || preload === "auto") {
    target.setAttribute("preload", preload);
  }
}

function copyCell(source: Element, target: HTMLElement) {
  const colspan = numericAttr(source.getAttribute("colspan"));
  const rowspan = numericAttr(source.getAttribute("rowspan"));
  if (colspan) {
    target.setAttribute("colspan", colspan);
  }
  if (rowspan) {
    target.setAttribute("rowspan", rowspan);
  }
  const align = source.getAttribute("align")?.toLowerCase();
  if (align === "left" || align === "center" || align === "right") {
    target.setAttribute("align", align);
  }
  if (target.tagName === "TH") {
    const scope = source.getAttribute("scope")?.toLowerCase();
    if (
      scope === "col" ||
      scope === "row" ||
      scope === "colgroup" ||
      scope === "rowgroup"
    ) {
      target.setAttribute("scope", scope);
    }
  }
}

function copyIframe(source: Element, target: HTMLIFrameElement) {
  const src = source.getAttribute("src")?.trim() ?? "";
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    throw new RejectHtml();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RejectHtml();
  }
  target.setAttribute("sandbox", "");
  target.setAttribute("referrerpolicy", "no-referrer");
  target.setAttribute("src", url.href);
}

function mediaSourceAllowed(
  tag: "img" | "video" | "audio",
  src: string,
): boolean {
  const trimmed = src.trim();
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:")
  ) {
    return false;
  }
  if (lower.startsWith("data:")) {
    if (tag === "img") {
      return lower.startsWith("data:image/");
    }
    if (tag === "audio") {
      return lower.startsWith("data:audio/");
    }
    return lower.startsWith("data:video/");
  }
  return classifyMarkdownAsset(trimmed) !== "invalid";
}

function directMediaUrl(
  tag: "img" | "video" | "audio",
  src: string,
): string | null {
  const passthrough = passthroughAssetUrl(src);
  if (passthrough && (tag === "img" || passthrough.startsWith("http"))) {
    return passthrough;
  }
  const lower = src.trim().toLowerCase();
  if (tag === "audio" && lower.startsWith("data:audio/")) {
    return src.trim();
  }
  if (tag === "video" && lower.startsWith("data:video/")) {
    return src.trim();
  }
  return null;
}

function numericAttr(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  return /^\d{1,4}$/.test(trimmed) ? trimmed : null;
}
