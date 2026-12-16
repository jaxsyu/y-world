import type { Reader } from "./pdf/reader";

const row = 158;
type Thumb = {
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  job?: AbortController;
  done?: boolean;
};

export function mountThumbs(
  reader: Reader,
  jump: (index: number) => void,
  signal: AbortSignal,
) {
  const toggle = document.getElementById("pdf-toggle")!;
  const nav = document.getElementById("pdf-thumbs")!;
  const list = document.createElement("div");
  list.style.height = reader.ratios.length * row + "px";
  nav.replaceChildren(list);
  const items = new Map<number, Thumb>();
  let current = 0;
  let painting = false;
  async function paint() {
    if (painting) return;
    painting = true;
    try {
      while (!signal.aborted) {
        const next = Array.from(items).find(([, item]) => !item.done);
        if (!next) break;
        const [index, item] = next;
        const job = new AbortController();
        item.job = job;
        try {
          const ratio = reader.ratios[index];
          const pixels = Math.max(
            1,
            Math.floor(
              Math.min(106, 118 / ratio) * Math.min(devicePixelRatio, 2),
            ),
          );
          const image = await reader.render(index, pixels, job.signal);
          if (job.signal.aborted) continue;
          item.canvas.width = image.width;
          item.canvas.height = image.height;
          item.canvas.getContext("2d")!.putImageData(image, 0, 0);
        } catch {
          if (!job.signal.aborted) {
            item.canvas.hidden = true;
            item.button.title = "缩略图加载失败，点击跳转";
          }
        } finally {
          item.done = true;
          item.job = undefined;
        }
      }
    } finally {
      painting = false;
    }
  }
  function update() {
    const low = Math.max(0, Math.floor(nav.scrollTop / row) - 1);
    const high = nav.hidden
      ? -1
      : Math.min(
          reader.ratios.length - 1,
          Math.ceil((nav.scrollTop + nav.clientHeight) / row),
        );
    for (const [i, item] of items) {
      if (i < low || i > high) {
        item.job?.abort();
        item.canvas.width = 0;
        item.button.remove();
        items.delete(i);
      }
    }
    for (let i = low; i <= high; i++) {
      let item = items.get(i);
      if (!item) {
        const button = document.createElement("button");
        const canvas = document.createElement("canvas");
        button.dataset.thumb = String(i + 1);
        button.setAttribute("aria-label", "第 " + (i + 1) + " 页");
        button.style.top = i * row + "px";
        button.style.height = row - 6 + "px";
        button.append(canvas, String(i + 1));
        button.onclick = () => {
          if (innerWidth <= 680) show(false);
          jump(i);
        };
        list.append(button);
        item = { button, canvas };
        items.set(i, item);
      }
      item.button.setAttribute("aria-current", String(i === current));
    }
    void paint();
  }
  function follow() {
    const y = current * row;
    if (y < nav.scrollTop || y + row > nav.scrollTop + nav.clientHeight)
      nav.scrollTop = y - (nav.clientHeight - row) / 2;
    update();
  }
  function show(open: boolean) {
    nav.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) follow();
    else update();
  }
  const observer = new ResizeObserver(update);
  observer.observe(nav);
  toggle.hidden = false;
  toggle.addEventListener("click", () => show(!!nav.hidden), { signal });
  nav.addEventListener("scroll", update, { signal, passive: true });
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      show(false);
      toggle.hidden = true;
      nav.replaceChildren();
    },
    { once: true },
  );
  return (index: number) => {
    if (current === index) return;
    current = index;
    if (!nav.hidden) follow();
  };
}
