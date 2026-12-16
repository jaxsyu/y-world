import { invoke } from "@tauri-apps/api/core";
import type { PdfControls } from "./pdf-view";
import type { Change } from "./refresh";
import { passthroughAssetUrl } from "@/features/markdown/markdown-asset-ref";
import { linkKind, renderMarkdown } from "./render";
import { clearMatches, findMatches } from "./find";
import { scheduleExtensions } from "./extensions";
import "./preview.css";

interface Delivery {
  fileId?: string;
  error?: string;
  prompt?: boolean;
  externalFailed?: boolean;
  assetUrl?: string;
}
interface Navigation {
  fileId: string;
  fragment: string;
  canBack: boolean;
  canForward: boolean;
  focused: boolean;
}
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const article = document.querySelector("article")!;
const main = document.querySelector("main")!;
const query = el("query") as HTMLInputElement;
const front = el("front") as HTMLDetailsElement;
const outline = el("outline");
const lightbox = el("lightbox");
let fileId = "";
let page = new AbortController();
let content = new AbortController();
let copies = new WeakMap<Element, string>();
let byId = new Map<string, Element>();
let busy = false;
let noticeTimer = 0;
function notice(message: string) {
  el("notice").textContent = message;
  el("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (el("notice").hidden = true), 3200);
}

const dark = matchMedia("(prefers-color-scheme: dark)");
function theme() {
  document.documentElement.dataset.theme = dark.matches ? "dark" : "light";
}
theme();
dark.addEventListener("change", theme);
let zoom = 100;
function setZoom(value: number) {
  zoom = Math.min(250, Math.max(60, value || 100));
  el("page").style.fontSize = (17 * zoom) / 100 + "px";
  el("reset").textContent = zoom + "%";
  try {
    localStorage.setItem("yw-preview-zoom", String(zoom));
  } catch {
    /* session-only zoom */
  }
}
try {
  setZoom(Number(localStorage.getItem("yw-preview-zoom")));
} catch {
  setZoom(100);
}
let pdfControls: PdfControls | undefined;
function adjustZoom(step: number) {
  if (pdfControls) pdfControls.zoom(step);
  else setZoom(step ? zoom + step : 100);
}
button("minus").onclick = () => adjustZoom(-10);
button("plus").onclick = () => adjustZoom(10);
button("reset").onclick = () => adjustZoom(0);

let found = { matches: [] as HTMLElement[][], truncated: false };
let current = -1;
function move(delta: number, scroll = true) {
  if (pdfControls) return pdfControls.find(query.value, delta);
  const { matches, truncated } = found;
  matches[current]?.forEach((m) => m.classList.remove("current"));
  current = matches.length
    ? (current + delta + matches.length) % matches.length
    : -1;
  matches[current]?.forEach((m) => m.classList.add("current"));
  const first = matches[current]?.[0];
  if (first && scroll) {
    for (let p = first.parentElement; p && p !== article; p = p.parentElement)
      if (p instanceof HTMLDetailsElement) p.open = true;
    first.scrollIntoView({ block: "center" });
  }
  el("count").textContent =
    current + 1 + " / " + matches.length + (truncated ? "+" : "");
}
function search() {
  if (pdfControls) return pdfControls.find(query.value);
  current = -1;
  found = findMatches(article, query.value);
  move(1);
}
function updateContent(change: () => void) {
  if (!query.value) return change();
  clearMatches(article);
  change();
  found = findMatches(article, query.value);
  current = Math.max(0, Math.min(current, found.matches.length - 1));
  move(0, false);
}
function closeSearch() {
  pdfControls?.find("");
  clearMatches(article);
  found = { matches: [], truncated: false };
  el("search").hidden = true;
  query.value = "";
}
button("find").onclick = () => {
  el("search").hidden = false;
  query.focus();
  query.select();
  if (!query.value) search();
};
query.oninput = search;
query.onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) move(e.shiftKey ? -1 : 1);
};
button("next").onclick = () => move(1);
button("previous").onclick = () => move(-1);
button("close-search").onclick = closeSearch;

function toggleOutline(show: boolean) {
  outline.hidden = !show;
  button("outline-toggle").setAttribute("aria-expanded", String(show));
}
let wantsOutline = innerWidth > 680;
button("outline-toggle").onclick = () =>
  toggleOutline((wantsOutline = !!outline.hidden));
function jump(fragment: string) {
  if (!fragment) {
    main.scrollTop = 0;
    return;
  }
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    /* literal % */
  }
  const target =
    byId.get(fragment) ??
    byId.get(decoded) ??
    byId.get("yw-h-" + decoded.toLowerCase());
  if (target) target.scrollIntoView({ block: "start" });
  else notice("未找到该标题");
}

function loadMedia(signal: AbortSignal, revision: string) {
  const id = fileId;
  const mediaObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const node = entry.target as HTMLImageElement | HTMLMediaElement;
        if (signal.aborted || !article.contains(node)) continue;
        mediaObserver.unobserve(node);
        const src = node.dataset.source ?? "";
        const fail = () => {
          if (signal.aborted || !article.contains(node)) return;
          const error = document.createElement("span");
          error.className = "image-error";
          error.textContent =
            node instanceof HTMLImageElement ? "无法加载图片" : "无法加载媒体";
          node.replaceWith(error);
        };
        node.onerror = fail;
        const url = passthroughAssetUrl(src);
        if (url && (node instanceof HTMLImageElement || /^https?:/i.test(url)))
          node.src = url;
        else if (src && node instanceof HTMLImageElement) {
          void invoke<string>("preview_image", { fileId: id, src, revision })
            .then((url) => {
              if (!signal.aborted && article.contains(node)) node.src = url;
            })
            .catch(fail);
        } else fail();
      }
    },
    { root: main, rootMargin: "400px" },
  );
  signal.addEventListener("abort", () => mediaObserver.disconnect(), {
    once: true,
  });
  article
    .querySelectorAll("img,video,audio")
    .forEach((node) => mediaObserver.observe(node));
}

function closeImage() {
  lightbox.hidden = true;
  lightbox.querySelector("img")!.removeAttribute("src");
}
lightbox.onclick = closeImage;
function status(text: string) {
  el("status").hidden = !text;
  el("status").textContent = text;
}
// Claiming the first-open prompt persists "asked". Wait for the visible
// WebView, and ignore a stale result if the reader has since navigated.
async function askOnFirstFrame(id: string) {
  if (id !== fileId) return;
  if (document.hidden) {
    document.addEventListener(
      "visibilitychange",
      () => void askOnFirstFrame(id),
      { once: true },
    );
    return;
  }
  try {
    const claimed = await invoke<boolean>("preview_prompt", { fileId: id });
    if (claimed && id === fileId) el("prompt").hidden = false;
  } catch {
    if (id === fileId) notice("无法读取打开偏好");
  }
}

function disposePage() {
  closeMenu();
  page.abort();
  pdfControls = undefined;
  el("reset").textContent = zoom + "%";
  content.abort();
  warning("");
  closeSearch();
  closeImage();
}
window.addEventListener("pagehide", disposePage);

async function showFile(id: string, fragment = "") {
  disposePage();
  page = new AbortController();
  const { signal } = page;
  byId.clear();
  article.replaceChildren();
  outline.replaceChildren();
  toggleOutline(false);
  button("outline-toggle").disabled = true;
  front.hidden = true;
  front.open = false;
  el("prompt").hidden = true;
  status("正在打开…");
  main.scrollTop = 0;
  fileId = id;
  const meta = await invoke<{ format: string; displayName: string }>(
    "get_file_meta",
    { fileId },
  );
  if (signal.aborted) return;
  el("name").textContent = document.title = meta.displayName;
  const pdf = meta.format === "pdf";
  document.querySelector<HTMLElement>(".zoom")!.hidden = pdf;
  button("edit").textContent = pdf ? "进入批注" : "在 Yworld 中编辑";
  button("edit").disabled = button("prompt-edit").disabled = pdf;
  button("more").disabled = false;
  button("find").disabled = meta.format !== "markdown";
  el("prompt-edit").textContent = pdf ? "直接批注" : "直接编辑";
  el("prompt-app").hidden = !navigator.platform.startsWith("Mac");
  el("question").textContent =
    "以后从系统打开 " + (pdf ? "PDF" : "Markdown") + " 文件时";
  if (pdf) {
    status("正在加载 PDF…");
    void import("./pdf")
      .then(({ previewPdf }) => {
        if (!signal.aborted)
          return previewPdf(id, article, signal, status, (fn) => {
            pdfControls = fn;
          });
      })
      .catch(() => {
        if (!signal.aborted) status("无法加载 PDF 阅读器");
      });
    return;
  }
  if (meta.format !== "markdown") {
    status("暂不支持预览此格式");
    return;
  }
  let revision: string | undefined;
  try {
    const first = await invoke<Change | { kind: "retry" }>("preview_refresh", {
      fileId,
      action: "check",
    });
    if (signal.aborted) return;
    if (first.kind === "content") {
      mount(renderMarkdown(first.text), first.revision);
      revision = first.revision;
      if (fragment) jump(fragment);
    }
  } finally {
    if (!signal.aborted)
      void import("./refresh")
        .then(({ watch }) => {
          if (!signal.aborted)
            watch({
              fileId: id,
              revision,
              signal,
              main,
              paused: () => busy,
              mount,
              warning,
            });
        })
        .catch(() => {
          if (!signal.aborted) warning("无法启用自动刷新");
        });
  }
}

function warning(text: string) {
  el("refresh-warning").textContent = text;
  el("refresh-warning").hidden = !text;
}

function mount(result: ReturnType<typeof renderMarkdown>, revision: string) {
  content.abort();
  content = new AbortController();
  const { signal } = content;
  closeImage();
  outline.replaceChildren();
  byId = result.byId;
  copies = result.copies;
  front.hidden = result.frontMatter == null;
  front.querySelector("pre")!.textContent = result.frontMatter;
  for (const item of result.outline) {
    const link = document.createElement("button");
    const number = document.createElement("span");
    number.textContent = String(Number(item.target) + 1).padStart(2, "0");
    link.append(number, item.title);
    link.style.paddingLeft = 10 + 10 * (item.level - 1) + "px";
    link.onclick = () => {
      outline.querySelector("[aria-current]")?.removeAttribute("aria-current");
      link.setAttribute("aria-current", "true");
      jump(item.id);
      if (innerWidth <= 680) toggleOutline(false);
    };
    outline.append(link);
  }
  button("outline-toggle").disabled = !result.outline.length;
  toggleOutline(wantsOutline && !!result.outline.length);
  updateContent(() => article.replaceChildren(result.content));
  status("");
  loadMedia(signal, revision);
  scheduleExtensions(article, result.extensions, signal, updateContent, {
    math: async () => (await import("./typeset")).typeset,
    code: async () => (await import("./highlight")).highlight,
    mermaid: async () => {
      const { diagrams } = await import("./mermaid");
      return diagrams(signal, dark, updateContent);
    },
  });
  return signal;
}

async function navigate(action: "follow" | "back" | "forward", href?: string) {
  if (busy) return;
  closeMenu();
  busy = true;
  try {
    const next = await invoke<Navigation>("preview_navigate", {
      fileId,
      action,
      href,
    });
    if (next.focused) return;
    button("back").disabled = !next.canBack;
    button("forward").disabled = !next.canForward;
    await showFile(next.fileId, next.fragment).catch(() =>
      status("无法读取或解析此文档"),
    );
  } catch {
    notice("无法打开此链接，仅支持相对路径的 Markdown 和 PDF 文件");
  } finally {
    busy = false;
  }
}
button("back").onclick = () => void navigate("back");
button("forward").onclick = () => void navigate("forward");

article.onclick = async (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const copy = target.closest("button");
  const code = copy && copies.get(copy);
  if (code != null) {
    try {
      await navigator.clipboard.writeText(code);
      notice("已复制");
    } catch {
      notice("无法访问剪贴板，请手动复制");
    }
    return;
  }
  const anchor = target.closest("a");
  if (anchor) {
    e.preventDefault();
    if (!e.isTrusted) return;
    const href = anchor.getAttribute("href") ?? "";
    switch (linkKind(href)) {
      case "anchor":
        jump(href.slice(1));
        break;
      case "external":
        await invoke("preview_external", { fileId, href }).catch(() =>
          notice("无法打开外部链接"),
        );
        break;
      case "local":
        await navigate("follow", href);
        break;
      default:
        notice("已拦截此链接");
    }
  } else if (target instanceof HTMLImageElement && target.src) {
    const image = lightbox.querySelector("img")!;
    image.src = target.src;
    image.alt = target.alt;
    lightbox.hidden = false;
    lightbox.querySelector("button")!.focus();
  }
};
for (const type of ["auxclick", "contextmenu", "dragstart"])
  article.addEventListener(type, (e) => {
    if (e.target instanceof Element && e.target.closest("a,img"))
      e.preventDefault();
  });

let menuSession: AbortController | undefined;
function closeMenu() {
  menuSession?.abort();
  menuSession = undefined;
  el("open-menu").hidden = true;
  el("external-apps").replaceChildren();
  el("more").setAttribute("aria-expanded", "false");
}
button("more").onclick = async () => {
  if (menuSession) return closeMenu();
  if (busy || !fileId) return;
  menuSession = new AbortController();
  const { signal } = menuSession;
  const id = fileId;
  el("more").setAttribute("aria-expanded", "true");
  el("open-menu").hidden = false;
  if (!navigator.platform.startsWith("Mac")) return;
  const apps = el("external-apps");
  apps.textContent = "正在查找应用…";
  try {
    const { populate } = await import("./open-with");
    if (signal.aborted) return;
    await populate(apps, id, signal, async (event, action) => {
      if (!event.isTrusted || busy || signal.aborted || id !== fileId) return;
      closeMenu();
      busy = true;
      try {
        await action();
      } catch {
        if (id === fileId) notice("无法打开，请检查文件或应用后重试");
      } finally {
        busy = false;
      }
    });
  } catch {
    if (!signal.aborted) apps.textContent = "无法获取应用列表";
  }
};
function dismissMenu(e: Event) {
  if (
    menuSession &&
    !(e.target instanceof Element && e.target.closest("#more,#open-menu"))
  )
    closeMenu();
}
document.addEventListener("click", dismissMenu);
document.addEventListener("focusin", dismissMenu);
button("reveal").onclick = () => {
  closeMenu();
  void invoke("reveal_in_finder", { fileId }).catch(() =>
    notice("无法显示文件"),
  );
};
async function edit() {
  if (busy || !fileId || button("edit").disabled) return;
  closeMenu();
  busy = true;
  const title = button("edit").textContent;
  button("edit").textContent = "正在打开…";
  button("edit").disabled = true;
  await invoke("open_in_editor", { fileId })
    .catch(() => notice("暂时无法打开编辑器，预览窗口仍在"))
    .finally(() => {
      busy = false;
      button("edit").textContent = title;
      button("edit").disabled = false;
    });
}
button("edit").onclick = edit;
el("prompt").onclick = async (e) => {
  const choice = (e.target as HTMLElement).dataset.choice;
  if (!choice || busy || (choice === "external" && !e.isTrusted)) return;
  busy = true;
  try {
    const saved = await invoke<boolean | null>("preview_prompt", {
      fileId,
      choice,
    });
    if (saved === null) return;
    el("prompt").hidden = true;
    notice(
      saved
        ? "已保存，可在 设置 › 通用 › 打开方式 修改"
        : "打开偏好已在其他窗口更改",
    );
    busy = false;
    if (saved && choice === "edit") await edit();
  } catch (reason) {
    notice(
      choice !== "external"
        ? "保存失败，请重试"
        : reason === "save failed"
          ? "文件已打开，但未能保存偏好"
          : "无法用该应用打开，请重新选择",
    );
  } finally {
    busy = false;
  }
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!lightbox.hidden) closeImage();
    else if (menuSession) {
      closeMenu();
      button("more").focus();
    } else closeSearch();
    return;
  }
  if (!e.metaKey && !e.ctrlKey) return;
  const key = e.key.toLowerCase();
  const commands: Record<string, string> = {
    f: "find",
    "=": "plus",
    "+": "plus",
    "-": "minus",
    "0": "reset",
    "[": "back",
    "]": "forward",
  };
  if (typeof commands[key] === "string") {
    e.preventDefault();
    const target = button(commands[key]);
    if (!target.closest("[hidden]")) target.click();
  }
});

async function boot() {
  try {
    await invoke("spike_mode");
  } catch {
    let reason = "signal";
    let promptId: string | undefined;
    let externalFailed = false;
    try {
      const delivery = await invoke<Delivery | null>("preview_ready");
      if (!delivery?.fileId || delivery.error) {
        status(delivery?.error ?? "没有文件");
        reason = "error";
      } else {
        if (delivery.assetUrl) new Image().src = delivery.assetUrl;
        await showFile(delivery.fileId);
        externalFailed = !!delivery.externalFailed;
        if (delivery.prompt) promptId = delivery.fileId;
      }
    } catch {
      status("无法读取或解析此文档");
      reason = "error";
    }
    // Hidden WKWebViews do not fire requestAnimationFrame until after show.
    window.setTimeout(async () => {
      await invoke("preview_show", { reason });
      if (externalFailed)
        notice("指定应用无法打开文件，已改用预览。可在设置中更换应用。");
      const id = promptId;
      if (id) window.requestAnimationFrame(() => void askOnFirstFrame(id));
    }, 0);
    return;
  }
  await (await import("./spike")).spike();
}
void boot();
