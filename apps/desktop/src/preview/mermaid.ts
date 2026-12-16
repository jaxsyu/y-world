import { drawDiagram } from "./diagram-render";
import type { Renderer } from "./extensions";
import "./mermaid.css";

type Update = (change: () => void) => void;

function action(label: string, click: () => void, text = label) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.textContent = text;
  button.onclick = click;
  return button;
}

function controls(
  panel: HTMLElement,
  viewport: HTMLElement,
  signal: AbortSignal,
) {
  let scale = 1;
  let x = 0;
  let y = 0;
  const reset = action("复位", () => {
    scale = 1;
    x = y = 0;
    paint();
  });
  function paint() {
    viewport.style.setProperty(
      "--diagram-transform",
      `translate(${x}px, ${y}px) scale(${scale})`,
    );
    reset.textContent = Math.round(scale * 100) + "%";
  }
  function zoom(factor: number, dx = 0, dy = 0) {
    const next = Math.min(4, Math.max(0.25, scale * factor));
    x = dx - ((dx - x) * next) / scale;
    y = dy - ((dy - y) * next) / scale;
    scale = next;
    paint();
  }
  paint();
  viewport.onwheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const box = viewport.getBoundingClientRect();
    zoom(
      e.deltaY < 0 ? 1.1 : 1 / 1.1,
      e.clientX - box.left - box.width / 2,
      e.clientY - box.top - box.height / 2,
    );
  };
  viewport.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    e.preventDefault();
    viewport.setPointerCapture(e.pointerId);
    const left = e.clientX - x,
      top = e.clientY - y;
    viewport.onpointermove = (move) => {
      if (move.pointerId !== e.pointerId) return;
      x = move.clientX - left;
      y = move.clientY - top;
      paint();
    };
  };
  viewport.onlostpointercapture = () => {
    viewport.onpointermove = null;
  };

  // WKWebView may not expose the Fullscreen API. The same panel can also
  // fill the reader window, with an explicit exit and Escape in both modes.
  function expanded(value: boolean) {
    panel.classList.toggle("expanded", value);
    full.textContent = value ? "退出全屏" : "全屏";
    full.setAttribute("aria-label", full.textContent);
    full.title = full.textContent;
    if (value) document.addEventListener("keydown", escape, true);
    else document.removeEventListener("keydown", escape, true);
  }
  function exit() {
    if (document.fullscreenElement === panel)
      void document.exitFullscreen().catch(() => {});
    expanded(false);
  }
  function escape(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    exit();
  }
  const full = action("全屏", () => {
    if (panel.classList.contains("expanded")) return exit();
    expanded(true);
    void panel.requestFullscreen?.().catch(() => {
      /* keep window-sized fallback */
    });
  });
  panel.onfullscreenchange = () =>
    expanded(document.fullscreenElement === panel);
  signal.addEventListener("abort", exit, { once: true });
  return [
    action("缩小图表", () => zoom(1 / 1.2), "−"),
    reset,
    action("放大图表", () => zoom(1.2), "+"),
    full,
  ];
}

function mount(code: HTMLElement, signal: AbortSignal, update: Update) {
  const pre = code.parentElement!;
  const copy = pre.querySelector("button")!;
  const panel = document.createElement("figure");
  panel.className = "diagram";
  const bar = document.createElement("figcaption");
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.textContent = "Mermaid · 等待渲染";
  const viewport = document.createElement("div");
  viewport.className = "diagram-viewport";
  viewport.title = "拖动平移，按住 ⌘ 或 Ctrl 滚动缩放";
  const [smaller, reset, larger, full] = controls(panel, viewport, signal);
  const error = document.createElement("div");
  error.className = "diagram-error";
  let source = false;
  const toggle = action("源码", () =>
    update(() => {
      source = !source;
      show();
    }),
  );
  function show() {
    const ready = viewport.childElementCount > 0;
    viewport.hidden = !ready || source;
    pre.hidden = !viewport.hidden;
    toggle.hidden = !ready;
    toggle.textContent = source ? "图表" : "源码";
    toggle.title = toggle.textContent;
    toggle.setAttribute("aria-label", toggle.textContent);
    smaller.hidden = reset.hidden = larger.hidden = viewport.hidden;
    error.hidden = !error.textContent;
  }
  pre.replaceWith(panel);
  bar.append(status, smaller, reset, larger, full, toggle, copy);
  panel.append(bar, viewport, error, pre);
  show();
  return {
    panel,
    start() {
      status.textContent = "Mermaid · 正在渲染…";
    },
    finish(image?: HTMLImageElement, message = "") {
      update(() => {
        status.textContent = image ? "Mermaid" : "Mermaid · 已保留源码";
        error.textContent = message;
        viewport.replaceChildren(...(image ? [image] : []));
        show();
      });
    },
  };
}

export function diagrams(
  signal: AbortSignal,
  dark: MediaQueryList,
  update: Update,
): Renderer {
  type Job = ReturnType<typeof mount> & { source: string; version: number };
  const jobs = new Map<Element, Job>();
  const visible = new Set<Job>();
  let version = 0;
  let busy = false;
  let timer = 0;
  async function pump() {
    if (busy || signal.aborted) return;
    const job = [...visible].find(
      (item) => item.version !== version && item.panel.isConnected,
    );
    if (!job) return;
    busy = true;
    const requested = version;
    job.version = requested;
    const current = () =>
      !signal.aborted && job.panel.isConnected && requested === version;
    job.start();
    try {
      const src = await drawDiagram(job.source, dark.matches, current);
      if (!src || !current()) return;
      const image = new Image();
      image.alt = "Mermaid 图表";
      image.draggable = false;
      image.src = src;
      await image.decode();
      if (current()) job.finish(image);
    } catch (error) {
      if (current())
        job.finish(
          undefined,
          error instanceof Error ? error.message : "图表无法渲染",
        );
    } finally {
      busy = false;
      if (!signal.aborted) timer = window.setTimeout(pump, 0);
    }
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const job = jobs.get(entry.target);
      if (!job) continue;
      if (entry.isIntersecting) visible.add(job);
      else visible.delete(job);
    }
    void pump();
  });
  const refresh = () => {
    version++;
    void pump();
  };
  if (!signal.aborted) {
    dark.addEventListener("change", refresh);
    signal.addEventListener(
      "abort",
      () => {
        dark.removeEventListener("change", refresh);
        clearTimeout(timer);
        observer.disconnect();
        visible.clear();
        jobs.clear();
      },
      { once: true },
    );
  }
  return async ({ source }) =>
    (code) => {
      const ui = mount(code, signal, update);
      jobs.set(ui.panel, { ...ui, source, version: -1 });
      observer.observe(ui.panel);
    };
}
