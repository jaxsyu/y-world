// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import html from "../../preview.html?raw";
import { mountPages } from "./pdf-view";

let controller: AbortController;
let host: HTMLElement;
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = {
  signature: "none" as const,
  canCopy: true,
  geometry: vi.fn(async () => ({
    length: 0,
    hit: () => null,
    word: () => null,
    boxes: () => [],
  })),
  copy: vi.fn(),
  search: vi.fn(),
};
const image = { width: 800, height: 1000 } as ImageData;

beforeEach(() => {
  document.body.innerHTML = html.split("<body>")[1].split("<script")[0];
  controller = new AbortController();
  host = document.querySelector("article")!;
  Object.defineProperties(document.querySelector("main")!, {
    clientWidth: { value: 848 },
    clientHeight: { value: 600 },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  controller.abort();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("cancels the old page, ignores late pixels and releases canvases on navigation", async () => {
  let finish!: (image: ImageData) => void;
  const render = vi
    .fn<
      (index: number, width: number, signal: AbortSignal) => Promise<ImageData>
    >()
    .mockResolvedValue(image)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
  const ready = vi.fn();
  mountPages(
    { ...text, ratios: Array(120).fill(1.25), render },
    host,
    controller.signal,
    ready,
    vi.fn(),
  );
  expect(render.mock.calls[0][0]).toBe(0);
  const field = document.querySelector<HTMLInputElement>("#pdf-number")!;
  field.value = "58";
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(render.mock.calls[0][2].aborted).toBe(true);
  finish(image);
  await nextFrame();
  expect(render.mock.calls[1][0]).toBe(57);
  expect(ready).toHaveBeenCalledOnce();
  expect(host.querySelector('[data-page="1"]')).toBeNull();
  const canvases = Array.from(host.querySelectorAll("canvas"));
  expect(canvases).toHaveLength(3);
  controller.abort();
  expect(host.children.length).toBe(0);
  expect(canvases.every((c) => c.width === 0)).toBe(true);
  expect(document.getElementById("pdf-pages")!.hidden).toBe(true);
});

it("retries a failed raster without replacing the document or neighbouring page", async () => {
  const render = vi
    .fn(async () => image)
    .mockRejectedValueOnce(new Error("raster"));
  mountPages(
    { ...text, ratios: [1.25, 1.25], render },
    host,
    controller.signal,
    vi.fn(),
    vi.fn(),
  );
  await nextFrame();
  const other = host.querySelector('[data-page="2"] canvas');
  expect(other).not.toBeNull();
  host.querySelector("button")!.click();
  await nextFrame();
  expect(host.querySelector('[data-page="1"] canvas')).not.toBeNull();
  expect(host.querySelector('[data-page="2"] canvas')).toBe(other);
  expect(render).toHaveBeenCalledTimes(3);
});
