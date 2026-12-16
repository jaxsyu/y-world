import { expect, it } from "vitest";
import { layout, pageAt, rasterWidth, reanchor } from "./pdf-layout";

it("resolves mixed page heights and the two edges of a long document", () => {
  const ratios = Array.from({ length: 120 }, (_, i) => (i % 2 ? 0.65 : 1.4));
  const view = layout(ratios, 848, 100);
  expect(view.pages[0]).toEqual({ top: 18, height: 1120 });
  expect(view.pages[1]).toEqual({ top: 1156, height: 520 });
  for (const [i, p] of view.pages.entries()) {
    expect(pageAt(view, p.top)).toBe(i);
    expect(pageAt(view, p.top + p.height)).toBe(i);
  }
  expect(pageAt(view, -100)).toBe(0);
  expect(pageAt(view, view.height + 100)).toBe(119);
});

it("keeps the same page and fractional position when resizing or zooming", () => {
  const ratios = [0.5, 1.8, 1, 0.9];
  const from = layout(ratios, 1100, 70);
  const to = layout(ratios, 611, 180);
  const y = from.pages[2].top + from.pages[2].height * 0.73;
  const mapped = reanchor(from, to, y);
  expect(pageAt(to, mapped)).toBe(2);
  expect((mapped - to.pages[2].top) / to.pages[2].height).toBeCloseTo(0.73);
  expect(reanchor(to, from, mapped)).toBeCloseTo(y);
});

it.each([0.2, 1, 1.5, 3, 35])("bounds raster memory at ratio %s", (ratio) => {
  const width = rasterWidth(2400, ratio, 3);
  expect(width).toBeGreaterThan(0);
  expect(width ** 2 * ratio).toBeLessThanOrEqual(4000000);
  expect(width * Math.max(1, ratio)).toBeLessThanOrEqual(3072);
});
