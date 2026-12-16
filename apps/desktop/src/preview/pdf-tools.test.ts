// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountFind } from "./pdf-find";
import { ordered, selectedRange, mountSelection } from "./pdf-selection";
import { mountThumbs } from "./pdf-thumbs";
import type { Reader } from "./pdf/reader";

let controller: AbortController;
const hit = {
  index: 2,
  boxes: [{ x: 0.1, y: 0.4, width: 0.25, height: 0.05 }],
};
const reader: Reader = {
  ratios: Array(120).fill(1.25),
  signature: "none" as const,
  canCopy: true,
  notes: vi.fn(async () => []),
  geometry: vi.fn(),
  copy: vi.fn(),
  render: vi.fn(),
  search: vi.fn(),
};
beforeEach(() => {
  vi.useFakeTimers();
  controller = new AbortController();
  document.body.innerHTML =
    '<output id="count"></output><button id="pdf-toggle"></button><nav id="pdf-thumbs" hidden></nav><main tabindex="-1"></main>';
});
afterEach(() => {
  controller.abort();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("orders reverse drags and includes both endpoints across pages", () => {
  const [a, b] = ordered(
    { index: 4, offset: 1, length: 40 },
    { index: 1, offset: 7, length: 12 },
  );
  expect(selectedRange(0, a, b)).toBeNull();
  expect(selectedRange(1, a, b)).toEqual({ start: 7, count: 5 });
  expect(selectedRange(2, a, b)).toBeUndefined();
  expect(selectedRange(4, a, b)).toEqual({ start: 0, count: 2 });
  expect(selectedRange(5, a, b)).toBeNull();
  const [c, d] = ordered(a, { ...a, offset: 3 });
  expect(selectedRange(1, c, d)).toEqual({ start: 3, count: 5 });
});

it("resumes search across batches and restores current highlights on remount", async () => {
  const search = vi
    .mocked(reader.search)
    .mockResolvedValueOnce({ hits: [hit], nextCursor: "next" })
    .mockResolvedValueOnce({
      hits: [{ ...hit, index: 119 }],
      nextCursor: null,
    });
  const reveal = vi.fn();
  const sheets = new Map<number, { node: HTMLElement }>();
  const { find, decorate } = mountFind(
    reader,
    sheets,
    reveal,
    controller.signal,
  );
  find("山谷");
  await vi.advanceTimersByTimeAsync(160);
  expect(search).toHaveBeenLastCalledWith("山谷", "next", expect.anything());
  expect(reveal).toHaveBeenCalledWith(hit);
  const node = document.createElement("div");
  sheets.set(2, { node });
  decorate(2);
  expect(node.querySelector<HTMLElement>(".current")?.style.top).toBe("40%");
  find("山谷", -1);
  expect(reveal.mock.lastCall?.[0].index).toBe(119);
  expect(node.querySelector(".current")).toBeNull();
  expect(document.getElementById("count")!.textContent).toBe("2 / 2");
  find("山谷", 1);
  expect(node.querySelectorAll(".current")).toHaveLength(1);
  find("");
  expect(node.children).toHaveLength(0);
});

it.each(["replace", "abort"])(
  "ignores late matches after %s",
  async (action) => {
    let finish!: (value: Awaited<ReturnType<Reader["search"]>>) => void;
    const search = vi.mocked(reader.search).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const reveal = vi.fn();
    const { find } = mountFind(reader, new Map(), reveal, controller.signal);
    find("old");
    await vi.advanceTimersByTimeAsync(160);
    if (action === "replace") find("new");
    else controller.abort();
    expect(search.mock.calls[0][2].aborted).toBe(true);
    finish({ hits: [hit], nextCursor: "next" });
    await vi.advanceTimersByTimeAsync(1);
    expect(reveal).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledOnce();
  },
);

it("reports truncated searches and stops at the display limit", async () => {
  const search = vi
    .mocked(reader.search)
    .mockResolvedValue({ hits: Array(100).fill(hit), nextCursor: "more" });
  const { find } = mountFind(reader, new Map(), vi.fn(), controller.signal);
  find("a");
  await vi.advanceTimersByTimeAsync(160);
  expect(search).toHaveBeenCalledTimes(10);
  expect(document.getElementById("count")!.textContent).toBe("1 / 1000+");
});

it("requests thumbnails only on demand and discards late and offscreen renders", async () => {
  const nav = document.getElementById("pdf-thumbs")!;
  Object.defineProperty(nav, "clientHeight", { value: 620 });
  const toggle = document.getElementById("pdf-toggle")!;
  const render = vi
    .mocked(reader.render)
    .mockReturnValue(new Promise(() => {}));
  const jump = vi.fn();
  const follow = mountThumbs(reader, jump, controller.signal);
  expect(render).not.toHaveBeenCalled();
  toggle.click();
  expect(render.mock.calls[0][0]).toBe(0);
  const canvas = nav.querySelector("canvas")!;
  follow(57);
  expect(render.mock.calls[0][2].aborted).toBe(true);
  expect(canvas.width).toBe(0);
  expect(nav.querySelectorAll("canvas").length).toBeLessThan(9);
  nav.querySelector<HTMLButtonElement>('[aria-current="true"]')!.click();
  expect(jump).toHaveBeenCalledWith(57);
  toggle.click();
  expect(nav.querySelector("canvas")).toBeNull();
  controller.abort();
  expect(toggle.hidden).toBe(true);
});

it("aborts text layout when its sheet leaves the viewport", async () => {
  const main = document.querySelector("main")!;
  const node = document.createElement("div");
  let finish!: (value: Awaited<ReturnType<Reader["geometry"]>>) => void;
  const geometry = vi.mocked(reader.geometry).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const selection = mountSelection(reader, main, controller.signal);
  const load = selection.load(2, node);
  selection.remove(2);
  expect(geometry.mock.calls[0][1].aborted).toBe(true);
  finish({ length: 4, hit: () => 1, word: () => null, boxes: () => [] });
  await load;
  expect(node.classList.contains("pdf-selectable")).toBe(false);
  controller.abort();
  expect(main.children).toHaveLength(0);
});
