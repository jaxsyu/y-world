let mermaidReady: Promise<typeof import("mermaid").default> | null = null;

interface Inflight {
  content: string;
  block: HTMLElement | null;
  gen: number;
  cancelled: boolean;
}

interface DiagramView {
  scale: number;
  x: number;
  y: number;
  side: boolean;
}

const inflight: Inflight[] = [];
const generations = new WeakMap<HTMLElement, number>();
const MIN_SCALE = 0.25;
const MAX_SCALE = 4;

function loadMermaid() {
  mermaidReady ??= import("mermaid").then((mod) => {
    mod.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      fontFamily: "inherit",
    });
    return mod.default;
  });
  return mermaidReady;
}

export interface MermaidPreviewLabels {
  loading: string;
  failure: string;
  layoutStack: string;
  layoutSide: string;
  fullscreen: string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
}

export function renderMermaidPreview(
  language: string,
  content: string,
  labels: MermaidPreviewLabels,
  applyPreview?: (value: string) => void,
): HTMLElement | null {
  if (language !== "mermaid") {
    return null;
  }
  const host = document.createElement("div");
  host.className = "yw-mermaid";
  host.textContent = labels.loading;
  const job = beginRender(content);
  const id = `yw-mermaid-${crypto.randomUUID().replaceAll("-", "")}`;
  void loadMermaid()
    .then((mermaid) => mermaid.render(id, content))
    .then(({ svg }) => publish(job, labels, svg, false, applyPreview, host))
    .catch((error: unknown) => {
      publish(
        job,
        labels,
        errorText(error, labels.failure),
        true,
        applyPreview,
        host,
      );
    })
    .finally(() => {
      const index = inflight.indexOf(job);
      if (index >= 0) {
        inflight.splice(index, 1);
      }
    });
  return host;
}

export function bindMermaidChrome(host: HTMLElement): () => void {
  const onClick = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest("[data-yw-mermaid-action]");
    if (!(button instanceof HTMLButtonElement) || !host.contains(button)) {
      return;
    }
    const block = button.closest(".milkdown-code-block");
    if (!(block instanceof HTMLElement)) {
      return;
    }
    const view = readView(block);
    const action = button.dataset.ywMermaidAction;
    if (action === "layout") {
      view.side = !view.side;
      writeView(block, view);
      button.textContent = view.side
        ? (button.dataset.labelStack ?? "")
        : (button.dataset.labelSide ?? "");
      return;
    }
    if (action === "zoom-in") {
      view.scale = clampScale(view.scale * 1.2);
      writeView(block, view);
      return;
    }
    if (action === "zoom-out") {
      view.scale = clampScale(view.scale / 1.2);
      writeView(block, view);
      return;
    }
    if (action === "zoom-reset") {
      view.scale = 1;
      view.x = 0;
      view.y = 0;
      writeView(block, view);
      return;
    }
    if (action === "fullscreen") {
      const panel = button.closest(".yw-mermaid");
      if (!(panel instanceof HTMLElement) || !panel.requestFullscreen) {
        return;
      }
      if (document.fullscreenElement === panel) {
        void document.exitFullscreen();
      } else {
        void panel.requestFullscreen();
      }
    }
  };

  const onWheel = (event: WheelEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const viewport = target.closest(".yw-mermaid-viewport");
    if (!(viewport instanceof HTMLElement) || !host.contains(viewport)) {
      return;
    }
    const block = viewport.closest(".milkdown-code-block");
    if (!(block instanceof HTMLElement)) {
      return;
    }
    event.preventDefault();
    const view = readView(block);
    const next = clampScale(view.scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    const rect = viewport.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const ratio = next / view.scale;
    writeView(block, {
      scale: next,
      x: px - (px - view.x) * ratio,
      y: py - (py - view.y) * ratio,
      side: view.side,
    });
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button")) {
      return;
    }
    const viewport = target.closest(".yw-mermaid-viewport");
    if (!(viewport instanceof HTMLElement) || !host.contains(viewport)) {
      return;
    }
    const block = viewport.closest(".milkdown-code-block");
    if (!(block instanceof HTMLElement)) {
      return;
    }
    event.preventDefault();
    const originX = event.clientX;
    const originY = event.clientY;
    const origin = readView(block);
    const move = (ev: PointerEvent) => {
      writeView(block, {
        ...origin,
        x: origin.x + ev.clientX - originX,
        y: origin.y + ev.clientY - originY,
      });
    };
    const end = () => {
      viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerup", end);
      viewport.removeEventListener("pointercancel", end);
    };
    viewport.addEventListener("pointermove", move);
    viewport.addEventListener("pointerup", end);
    viewport.addEventListener("pointercancel", end);
  };

  host.addEventListener("click", onClick);
  host.addEventListener("wheel", onWheel, { passive: false });
  host.addEventListener("pointerdown", onPointerDown);
  return () => {
    host.removeEventListener("click", onClick);
    host.removeEventListener("wheel", onWheel);
    host.removeEventListener("pointerdown", onPointerDown);
  };
}

function publish(
  job: Inflight,
  labels: MermaidPreviewLabels,
  body: string,
  failed: boolean,
  applyPreview: ((value: string) => void) | undefined,
  host: HTMLElement,
) {
  if (isStale(job)) {
    return;
  }
  const html = previewMarkup(labels, readView(job.block), body, failed);
  if (applyPreview) {
    applyPreview(html);
    return;
  }
  host.innerHTML = html;
}

function beginRender(content: string): Inflight {
  const found = matchingBlocks(content);
  const block = found.length === 1 ? found[0] : null;
  const gen = block ? (generations.get(block) ?? 0) + 1 : 0;
  if (block) {
    generations.set(block, gen);
  }
  const codeMounted = document.querySelector(".milkdown-code-block .cm-line");
  for (const job of inflight) {
    if (job.cancelled) {
      continue;
    }
    if (block && job.block === block) {
      job.cancelled = true;
    } else if (
      !job.block &&
      codeMounted &&
      matchingBlocks(job.content).length === 0
    ) {
      job.cancelled = true;
    }
  }
  const job: Inflight = { content, block, gen, cancelled: false };
  inflight.push(job);
  return job;
}

function isStale(job: Inflight): boolean {
  if (job.cancelled) {
    return true;
  }
  if (job.block) {
    return generations.get(job.block) !== job.gen;
  }
  const codeMounted = document.querySelector(".milkdown-code-block .cm-line");
  return Boolean(codeMounted) && matchingBlocks(job.content).length === 0;
}

function matchingBlocks(content: string): HTMLElement[] {
  const wanted = normalizeSource(content);
  const found: HTMLElement[] = [];
  for (const node of document.querySelectorAll(".milkdown-code-block")) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const lines = node.querySelectorAll(".cm-line");
    if (!lines.length) {
      continue;
    }
    const text = Array.from(lines, (line) => line.textContent ?? "").join("\n");
    if (normalizeSource(text) === wanted) {
      found.push(node);
    }
  }
  return found;
}

function normalizeSource(value: string): string {
  return value.replaceAll("\r\n", "\n").trimEnd();
}

function readView(block: HTMLElement | null): DiagramView {
  if (!block) {
    return { scale: 1, x: 0, y: 0, side: false };
  }
  const scale = Number(block.dataset.ywMermaidScale);
  const x = Number(block.dataset.ywMermaidX);
  const y = Number(block.dataset.ywMermaidY);
  return {
    scale: clampScale(Number.isFinite(scale) && scale > 0 ? scale : 1),
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    side: block.classList.contains("yw-mermaid-side"),
  };
}

function writeView(block: HTMLElement, view: DiagramView) {
  block.dataset.ywMermaidScale = String(view.scale);
  block.dataset.ywMermaidX = String(view.x);
  block.dataset.ywMermaidY = String(view.y);
  block.classList.toggle("yw-mermaid-side", view.side);
  const stage = block.querySelector(".yw-mermaid-stage");
  if (stage instanceof HTMLElement) {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  }
}

function previewMarkup(
  labels: MermaidPreviewLabels,
  view: DiagramView,
  body: string,
  failed: boolean,
): string {
  const layoutLabel = view.side ? labels.layoutStack : labels.layoutSide;
  const canvas = failed
    ? `<pre class="yw-mermaid-error">${escapeText(body)}</pre>`
    : `<div class="yw-mermaid-viewport"><div class="yw-mermaid-stage" style="transform: translate(${view.x}px, ${view.y}px) scale(${view.scale})">${body}</div></div>`;
  return `<div class="yw-mermaid" data-yw-mermaid="1"><div class="yw-mermaid-toolbar"><button type="button" data-yw-mermaid-action="layout" data-label-stack="${escapeAttr(labels.layoutStack)}" data-label-side="${escapeAttr(labels.layoutSide)}">${escapeText(layoutLabel)}</button><button type="button" data-yw-mermaid-action="fullscreen">${escapeText(labels.fullscreen)}</button><button type="button" data-yw-mermaid-action="zoom-in">${escapeText(labels.zoomIn)}</button><button type="button" data-yw-mermaid-action="zoom-out">${escapeText(labels.zoomOut)}</button><button type="button" data-yw-mermaid-action="zoom-reset">${escapeText(labels.zoomReset)}</button></div>${canvas}</div>`;
}

function errorText(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message.trim()
      : typeof error === "string"
        ? error.trim()
        : "";
  if (!message || message === fallback) {
    return fallback;
  }
  return `${fallback}\n${message}`;
}

function clampScale(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

function escapeText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value: string): string {
  return escapeText(value).replaceAll('"', "&quot;");
}
