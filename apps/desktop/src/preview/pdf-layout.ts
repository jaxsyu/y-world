// Layout is in CSS pixels. Keep a small table of offsets, never a canvas or
// an observer per document page. A quarter turn is already in the ratio.
const gap = 18;
export function layout(ratios: number[], viewport: number, zoom: number) {
  const width = Math.round(
    (Math.min(960, Math.max(100, viewport - 48)) * zoom) / 100,
  );
  let height = gap;
  const pages = ratios.map((ratio) => {
    const page = {
      top: height,
      height: Math.max(1, Math.round(width * ratio)),
    };
    height += page.height + gap;
    return page;
  });
  return { width, height, pages };
}

export type Layout = ReturnType<typeof layout>;

export function pageAt({ pages }: Layout, y: number) {
  let low = 0;
  let high = pages.length;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (pages[mid].top - gap / 2 <= y) low = mid;
    else high = mid;
  }
  return low;
}

export function reanchor(from: Layout, to: Layout, y: number) {
  const index = pageAt(from, y);
  const prev = from.pages[index];
  const next = to.pages[index];
  return next.top + ((y - prev.top) * next.height) / prev.height;
}

// Limit each bitmap to ~16 MiB and its longer side to 3072 device pixels.
export function rasterWidth(width: number, ratio: number, density: number) {
  return Math.max(
    1,
    Math.floor(
      Math.min(
        width * Math.max(1, density),
        3072 / Math.max(1, ratio),
        Math.sqrt(4_000_000 / ratio),
      ),
    ),
  );
}
