import { mark } from "./pdf-find";
import type { Geometry, Reader } from "./pdf/reader";

type Position = { index: number; offset: number; length: number };
type Page = { node: HTMLElement; job: AbortController; geometry?: Geometry };

export function ordered(a: Position, b: Position) {
  return a.index < b.index || (a.index === b.index && a.offset <= b.offset)
    ? [a, b]
    : [b, a];
}

export function selectedRange(index: number, first: Position, last: Position) {
  if (index < first.index || index > last.index) return null;
  if (index !== first.index && index !== last.index) return undefined; // whole interior page
  const start = index === first.index ? first.offset : 0;
  const end = index === last.index ? last.offset + 1 : first.length;
  return { start, count: end - start };
}

export function mountSelection(
  reader: Reader,
  main: HTMLElement,
  signal: AbortSignal,
) {
  const pages = new Map<number, Page>();
  let anchor: Position | undefined, focus: Position | undefined;
  let drag: number | undefined,
    frame = 0;
  let extraction: AbortController | undefined;
  // Give the WebView a real selection for its native Copy menu and ⌘C.
  // Only materialize the selected range after a gesture, never a whole
  // document text layer. No clipboard writes on pointer or scroll events.
  const native = document.createElement("span");
  native.className = "pdf-native-selection";
  const status = document.createElement("span");
  status.className = "pdf-selection-status";
  status.setAttribute("role", "status");
  main.append(native, status);
  function highlight(index: number, { geometry, node }: Page) {
    node.querySelectorAll(".pdf-selected").forEach((el) => el.remove());
    if (!geometry || !anchor || !focus) return;
    const [first, last] = ordered(anchor, focus);
    const range = selectedRange(index, first, last);
    if (range === null) return;
    mark(
      node,
      geometry.boxes(range?.start ?? 0, range?.count ?? geometry.length),
      "pdf-selected",
    );
  }
  function draw() {
    pages.forEach((page, index) => highlight(index, page));
  }
  function stop() {
    cancelAnimationFrame(frame);
    if (drag !== undefined && main.hasPointerCapture(drag))
      main.releasePointerCapture(drag);
    drag = undefined;
  }
  function clear() {
    stop();
    extraction?.abort();
    native.replaceChildren();
    status.textContent = "";
    anchor = focus = undefined;
    draw();
  }
  async function prepare() {
    if (!anchor || !focus) return;
    if (!reader.canCopy) {
      status.textContent = "此 PDF 限制复制";
      return;
    }
    const [first, last] = ordered(anchor, focus);
    extraction = new AbortController();
    const job = extraction.signal;
    status.textContent = "正在提取选区…";
    try {
      const parts: string[] = [];
      for (let i = first.index; i <= last.index; i++) {
        const range = selectedRange(i, first, last);
        if (range === null) return;
        parts.push(await reader.copy(i, range, job));
        if (job.aborted) return;
      }
      status.textContent = "";
      if (document.activeElement !== main) return;
      native.textContent = parts.join("\n");
      document.getSelection()?.selectAllChildren(native);
    } catch {
      if (!job.aborted) status.textContent = "无法复制所选文字";
    }
  }
  function hit(e: MouseEvent) {
    for (const [index, { geometry, node }] of pages) {
      if (!geometry?.length) continue;
      const rect = node.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width,
        y = (e.clientY - rect.top) / rect.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) continue;
      const offset = geometry.hit(x, y);
      if (offset !== null) return { index, offset, length: geometry.length };
    }
  }
  function extend(e: PointerEvent) {
    const at = hit(e);
    if (at && (focus?.index !== at.index || focus.offset !== at.offset)) {
      focus = at;
      draw();
    }
  }
  function scroll(e: PointerEvent) {
    if (drag !== e.pointerId) return;
    const bounds = main.getBoundingClientRect();
    const speed =
      e.clientY < bounds.top + 24
        ? -12
        : e.clientY > bounds.bottom - 24
          ? 12
          : 0;
    if (!speed) return;
    const before = main.scrollTop;
    main.scrollTop += speed;
    if (before === main.scrollTop) return;
    extend(e);
    frame = requestAnimationFrame(() => scroll(e));
  }
  main.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch") return;
      clear();
      const at = hit(e);
      if (!at) return;
      e.preventDefault();
      main.focus({ preventScroll: true });
      anchor = at;
      drag = e.pointerId;
      main.setPointerCapture(drag);
    },
    { signal },
  );
  main.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId !== drag) return;
      extend(e);
      cancelAnimationFrame(frame);
      scroll(e);
    },
    { signal },
  );
  main.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId !== drag) return;
      if (focus) extend(e);
      stop();
      void prepare();
    },
    { signal },
  );
  main.addEventListener("pointercancel", clear, { signal });
  main.addEventListener(
    "dblclick",
    (e) => {
      const at = hit(e);
      if (!at) return;
      const word = pages.get(at.index)?.geometry?.word(at.offset);
      if (!word) return;
      e.preventDefault();
      clear();
      anchor = { ...at, offset: word.start };
      focus = { ...at, offset: word.start + word.count - 1 };
      draw();
      void prepare();
    },
    { signal },
  );
  main.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") clear();
    },
    { signal },
  );
  function remove(index: number) {
    pages.get(index)?.job.abort();
    pages.delete(index);
  }
  signal.addEventListener(
    "abort",
    () => {
      clear();
      pages.forEach((_, index) => remove(index));
      native.remove();
      status.remove();
    },
    { once: true },
  );
  return {
    remove,
    async load(index: number, node: HTMLElement) {
      if (pages.has(index)) return;
      const job = new AbortController();
      const page: Page = { node, job };
      pages.set(index, page);
      try {
        const geometry = await reader.geometry(index, job.signal);
        if (job.signal.aborted) return;
        page.geometry = geometry;
        if (geometry.length) node.classList.add("pdf-selectable");
        highlight(index, page);
      } catch {
        if (!job.signal.aborted) node.title = "此页文字不可选";
      }
    },
  };
}
