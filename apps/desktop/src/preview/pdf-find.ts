import type { Hit, Reader } from "./pdf/reader";

export function mark(
  node: HTMLElement,
  boxes: Hit["boxes"],
  className: string,
) {
  for (const box of boxes) {
    const part = document.createElement("span");
    part.className = className;
    Object.assign(part.style, {
      left: box.x * 100 + "%",
      top: box.y * 100 + "%",
      width: box.width * 100 + "%",
      height: box.height * 100 + "%",
    });
    node.append(part);
  }
}

// The cursor belongs to one query only. Retain geometry, never snippets or
// rendered pages. Reattach the highlights when a virtual page comes back.
export function mountFind(
  reader: Reader,
  sheets: Map<number, { node: HTMLElement }>,
  reveal: (hit: Hit) => void,
  signal: AbortSignal,
) {
  const count = document.getElementById("count")!;
  const hits: Hit[] = [];
  const byPage = new Map<number, Hit[]>();
  let current = -1;
  let suffix = "";
  let job: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function decorate(index: number) {
    const node = sheets.get(index)?.node;
    if (!node) return;
    node.querySelectorAll(".pdf-match").forEach((e) => e.remove());
    for (const hit of byPage.get(index) ?? [])
      mark(
        node,
        hit.boxes,
        hit === hits[current] ? "pdf-match current" : "pdf-match",
      );
  }
  function report() {
    count.textContent = current + 1 + " / " + hits.length + suffix;
  }
  function move(delta: number) {
    if (!hits.length) return;
    const last = hits[current];
    current = (current + delta + hits.length) % hits.length;
    const hit = hits[current];
    reveal(hit);
    if (last && last.index !== hit.index) decorate(last.index);
    decorate(hit.index);
    report();
  }
  async function scan(text: string, task: AbortSignal) {
    let cursor: string | undefined;
    try {
      do {
        const { hits: batch, nextCursor } = await reader.search(
          text,
          cursor,
          task,
        );
        if (task.aborted) return;
        const changed = new Set<number>();
        const truncated = hits.length + batch.length > 1000;
        for (const hit of batch) {
          if (hits.length === 1000) break;
          hits.push(hit);
          const page = byPage.get(hit.index) ?? [];
          page.push(hit);
          byPage.set(hit.index, page);
          changed.add(hit.index);
        }
        cursor = nextCursor ?? undefined;
        suffix = cursor ? "…" : "";
        if (current < 0 && hits.length) move(1);
        changed.forEach(decorate);
        if (hits.length >= 1000) {
          if (cursor || truncated) suffix = "+";
          break;
        }
        report();
      } while (cursor);
    } catch {
      if (task.aborted) return;
      suffix = " · 查找中断";
    }
    report();
  }
  function cancel() {
    clearTimeout(timer);
    job?.abort();
  }
  signal.addEventListener("abort", cancel, { once: true });
  function find(value: string, delta?: number) {
    if (delta !== undefined) return move(delta);
    cancel();
    hits.length = 0;
    byPage.clear();
    sheets.forEach((_, index) => decorate(index));
    current = -1;
    suffix = "";
    const text = value.trim();
    report();
    if (!text) return;
    count.textContent = "查找中…";
    job = new AbortController();
    const task = job.signal;
    timer = setTimeout(() => void scan(text, task), 150);
  }
  return { find, decorate };
}
