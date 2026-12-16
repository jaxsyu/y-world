import { layout, pageAt, rasterWidth, reanchor } from "./pdf-layout";
import type { Hit, Reader } from "./pdf/reader";
import { mountFind } from "./pdf-find";
import { loadNotes } from "./pdf-notes";
import { mountSelection } from "./pdf-selection";
import { mountThumbs } from "./pdf-thumbs";

export type PdfControls = ReturnType<typeof mountPages>;
type Sheet = {
  node: HTMLElement;
  paper: HTMLElement;
  canvas?: HTMLCanvasElement;
  pending?: AbortController;
  notes?: AbortController;
  failed?: boolean;
};

const button = (id: string) => document.getElementById(id) as HTMLButtonElement;

export function mountPages(
  reader: Reader,
  host: HTMLElement,
  signal: AbortSignal,
  ready: () => void,
  timeout: () => void,
) {
  const main = host.closest("main")!;
  const panel = document.getElementById("pdf-pages")!;
  const number = document.getElementById("pdf-number") as HTMLInputElement;
  const prev = button("pdf-prev");
  const next = button("pdf-next");
  const zoomButtons = document.querySelector<HTMLElement>(".zoom")!;
  const layers = document.getElementById("pdf-layers")!;
  const { ratios } = reader;
  const count = ratios.length;
  let zoom = 100;
  let current = 0;
  let jumpTop: number | undefined;
  let target: Hit | undefined;
  let width = main.clientWidth;
  let height = main.clientHeight;
  let view = layout(ratios, width, zoom);
  const sheets = new Map<number, Sheet>();
  const selection = mountSelection(reader, main, signal);
  const follow = mountThumbs(reader, jump, signal);
  const search = mountFind(reader, sheets, reveal, signal);
  let queue: number[] = [];
  let rendering = false;
  let first = true;

  function remove(sheet: Sheet) {
    sheet.pending?.abort();
    sheet.notes?.abort();
    releaseCanvas(sheet);
    sheet.node.remove();
  }

  function releaseCanvas(sheet: Sheet) {
    if (sheet.canvas) sheet.canvas.width = 0;
    sheet.canvas = undefined;
  }

  async function paint() {
    if (rendering) return;
    rendering = true;
    try {
      while (queue.length && !signal.aborted) {
        const index = queue.shift()!;
        const sheet = sheets.get(index);
        if (!sheet || sheet.failed) continue;
        const pixels = rasterWidth(view.width, ratios[index], devicePixelRatio);
        if (sheet.canvas?.width === pixels) continue;
        const job = new AbortController();
        sheet.pending = job;
        const timer = setTimeout(timeout, 20000);
        try {
          const image = await reader.render(index, pixels, job.signal);
          if (signal.aborted || job.signal.aborted) continue;
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("canvas unavailable");
          context.putImageData(image, 0, 0);
          releaseCanvas(sheet);
          sheet.canvas = canvas;
          sheet.paper.replaceChildren(canvas);
          void selection.load(index, sheet.node);
          if (!sheet.notes) {
            sheet.notes = new AbortController();
            void loadNotes(reader, index, sheet.node, sheet.notes.signal);
          }
          if (first) {
            first = false;
            ready();
          }
        } catch {
          if (signal.aborted || job.signal.aborted) continue;
          releaseCanvas(sheet);
          sheet.notes?.abort();
          sheet.notes = undefined;
          sheet.node
            .querySelectorAll(".pdf-note-trigger")
            .forEach((el) => el.remove());
          sheet.failed = true;
          const retry = document.createElement("button");
          retry.textContent = "第 " + (index + 1) + " 页加载失败，重试";
          retry.onclick = () => {
            sheet.failed = false;
            sheet.paper.textContent = "正在重试…";
            update();
          };
          sheet.paper.replaceChildren(retry);
        } finally {
          clearTimeout(timer);
          sheet.pending = undefined;
        }
      }
    } finally {
      rendering = false;
    }
  }

  function update() {
    if (signal.aborted) return;
    const top = main.scrollTop;
    const bottom = top + main.clientHeight;
    // pageAt splits the gap for the page counter. A gap alone doesn't
    // make the previous or following page visible for prefetch purposes.
    let start = pageAt(view, top);
    let end = pageAt(view, bottom);
    if (view.pages[start].top + view.pages[start].height <= top && start < end)
      start++;
    if (view.pages[end].top >= bottom && end > start) end--;
    // Several short pages may fit at a scroll boundary. Keep an explicit
    // jump selected even when centering that page is impossible.
    if (jumpTop !== top) {
      jumpTop = undefined;
      target = undefined;
      current =
        top <= 0
          ? 0
          : bottom >= view.height - 1
            ? count - 1
            : pageAt(view, (top + bottom) / 2);
    }
    if (document.activeElement !== number) number.value = String(current + 1);
    follow(current);
    prev.disabled = current === 0;
    next.disabled = current === count - 1;
    // Keep only the viewport and its immediate neighbours. Replace the
    // queue on each scroll so a jump never waits behind stale pages.
    const low = Math.max(0, start - 1);
    const high = Math.min(count - 1, end + 1);
    for (const [index, sheet] of sheets) {
      if (index < low || index > high) {
        selection.remove(index);
        remove(sheet);
        sheets.delete(index);
      }
    }
    queue = [];
    for (let index = low; index <= high; index++) {
      const page = view.pages[index];
      let sheet = sheets.get(index);
      if (!sheet) {
        const node = document.createElement("div");
        node.className = "pdf-sheet";
        node.dataset.page = String(index + 1);
        node.setAttribute("role", "group");
        node.setAttribute("aria-label", "第 " + (index + 1) + " 页");
        const paper = document.createElement("div");
        node.append(paper);
        paper.textContent = "第 " + (index + 1) + " 页";
        host.append(node);
        sheet = { node, paper };
        sheets.set(index, sheet);
        search.decorate(index);
      }
      sheet.node.style.top = page.top + "px";
      sheet.node.style.height = page.height + "px";
      queue.push(index);
    }
    queue.sort((a, b) => Math.abs(a - current) - Math.abs(b - current));
    void paint();
  }

  function resize() {
    const before = view;
    const x =
      (main.scrollLeft + width / 2 - Math.max(16, (width - before.width) / 2)) /
      before.width;
    const y = main.scrollTop + height / 2;
    const atTop = main.scrollTop === 0;
    width = main.clientWidth;
    height = main.clientHeight;
    view = layout(ratios, width, zoom);
    host.style.width = view.width + "px";
    host.style.height = view.height + "px";
    main.scrollLeft = x * view.width + 16 - width / 2;
    // A match near the edge may have been clamped to the first/last
    // viewport. Keep it visible through zoom until the user scrolls away.
    if (target) {
      reveal(target);
    } else if (jumpTop !== undefined && pageAt(before, y) !== current) {
      jump(current);
    } else {
      jumpTop = undefined;
      main.scrollTop = atTop ? 0 : reanchor(before, view, y) - height / 2;
    }
    button("reset").textContent = zoom + "%";
    button("minus").disabled = zoom <= 50;
    button("plus").disabled = zoom >= 250;
    for (const sheet of sheets.values()) sheet.pending?.abort();
    update();
  }

  function reveal(hit: Hit) {
    const { index, boxes } = hit;
    const box = boxes[0];
    if (!box) return jump(index);
    target = hit;
    const page = view.pages[index];
    current = index;
    main.scrollTop =
      page.top + (box.y + box.height / 2) * page.height - main.clientHeight / 2;
    main.scrollLeft =
      16 + (box.x + box.width / 2) * view.width - main.clientWidth / 2;
    jumpTop = main.scrollTop;
    update();
  }

  function jump(index: number) {
    const page = view.pages[index];
    if (!page) return;
    target = undefined;
    current = index;
    main.scrollTop =
      page.top - Math.max(18, (main.clientHeight - page.height) / 2);
    jumpTop = main.scrollTop;
    update();
  }
  const observer = new ResizeObserver(() => {
    if (width !== main.clientWidth || height !== main.clientHeight) resize();
  });
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      for (const sheet of sheets.values()) remove(sheet);
      sheets.clear();
      host.style.removeProperty("height");
      host.style.removeProperty("width");
      document.body.classList.remove("reading-pdf");
      button("find").disabled = true;
      document.getElementById("search")!.hidden = true;
      (document.getElementById("query") as HTMLInputElement).value = "";
      panel.hidden = layers.hidden = zoomButtons.hidden = true;
      button("minus").disabled = button("plus").disabled = false;
      button("reset").title = "恢复原始大小";
      main.scrollLeft = 0;
    },
    { once: true },
  );
  document.body.classList.add("reading-pdf");
  button("find").disabled = false;
  document.getElementById("pdf-total")!.textContent = "/ " + count;
  number.style.width = Math.max(4, String(count).length + 2) + "ch";
  panel.hidden = layers.hidden = zoomButtons.hidden = false;
  button("reset").title = "恢复适合窗口的宽度";
  prev.addEventListener("click", () => jump(current - 1), { signal });
  next.addEventListener("click", () => jump(current + 1), { signal });
  number.addEventListener("focus", () => number.select(), { signal });
  number.addEventListener(
    "blur",
    () => {
      number.value = String(current + 1);
    },
    { signal },
  );
  number.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") number.blur();
      if (event.key === "Enter" && !event.isComposing) {
        const target = Number(number.value);
        if (Number.isInteger(target) && target >= 1 && target <= count) {
          jump(target - 1);
          main.focus({ preventScroll: true });
        } else number.select();
      }
    },
    { signal },
  );
  main.addEventListener("scroll", update, { signal, passive: true });
  observer.observe(main);
  resize();
  return {
    find(text: string, delta?: number) {
      if (delta === undefined) target = undefined;
      search.find(text, delta);
    },
    zoom(step: number) {
      if (signal.aborted) return;
      zoom = step ? Math.min(250, Math.max(50, zoom + step)) : 100;
      resize();
    },
  };
}
