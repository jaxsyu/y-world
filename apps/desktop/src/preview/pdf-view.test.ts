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
  notes: vi.fn(async () => []),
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

it("shows the appearance warning only while reading a PDF", () => {
  const notice = document.getElementById("pdf-layers")!;
  expect(notice.hidden).toBe(true);
  mountPages(
    { ...text, ratios: [1.25], render: async () => image },
    host,
    controller.signal,
    vi.fn(),
    vi.fn(),
  );
  expect(notice.hidden).toBe(false);
  expect(notice.textContent).toContain("便签正文");
  expect(notice.textContent).toContain("表单值");
  controller.abort();
  expect(notice.hidden).toBe(true);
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

it("opens one plain-text note at a time and disposes the dialog on navigation", async () => {
  const box = { x: 0.4, y: 0.2, width: 0.05, height: 0.05 };
  const notes = vi.fn(async () => [
    { box, text: "<img src=x>\n第二行" },
    { box, text: "" },
  ]);
  const controls = mountPages(
    {
      ...text,
      canCopy: false,
      ratios: [1.25],
      render: async () => image,
      notes,
    },
    host,
    controller.signal,
    vi.fn(),
    vi.fn(),
  );
  await nextFrame();
  controls.zoom(1);
  await nextFrame();
  expect(notes).toHaveBeenCalledOnce();
  const triggers =
    host.querySelectorAll<HTMLButtonElement>(".pdf-note-trigger");
  expect(triggers.length).toBe(2);
  expect(host.textContent).not.toContain("第二行");
  triggers[0].click();
  const dialog = document.querySelector<HTMLDialogElement>(".pdf-note-dialog")!;
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector("img")).toBeNull();
  expect(dialog.querySelector("p")!.textContent).toBe("<img src=x>\n第二行");
  expect(dialog.dispatchEvent(new Event("copy", { cancelable: true }))).toBe(
    false,
  );
  dialog.querySelectorAll("button")[1].click();
  expect(dialog.textContent).toContain("没有正文");
  controller.abort();
  expect(dialog.isConnected).toBe(false);
});

it("cancels note reads when a page is evicted and ignores late replies", async () => {
  let finish!: () => void;
  let request!: AbortSignal;
  const notes = async (index: number, signal: AbortSignal) => {
    if (index !== 0) return [];
    request = signal;
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return [{ box: { x: 0, y: 0, width: 0.05, height: 0.05 }, text: "late" }];
  };
  mountPages(
    { ...text, ratios: [1, 1, 1, 1, 1], render: async () => image, notes },
    host,
    controller.signal,
    vi.fn(),
    vi.fn(),
  );
  await nextFrame();
  const first = host.querySelector('[data-page="1"]')!;
  const field = document.querySelector<HTMLInputElement>("#pdf-number")!;
  field.value = "5";
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(request.aborted).toBe(true);
  finish();
  await nextFrame();
  expect(first.querySelector(".pdf-note-trigger")).toBeNull();
});
