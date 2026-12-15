// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { position, restore, watch } from "./refresh";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const call = vi.mocked(invoke);
let page: AbortController;
let main: HTMLElement;
const changed = { kind: "content", text: "# 新标题", revision: "b" };
function start() {
  const mount = vi.fn(() => page.signal);
  const warning = vi.fn();
  let busy = false;
  watch({
    fileId: "file",
    revision: "a",
    signal: page.signal,
    main,
    mount,
    warning,
    paused: () => busy,
  });
  return {
    mount,
    warning,
    pause: (value: boolean) => {
      busy = value;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  call.mockReset();
  page = new AbortController();
  main = document.createElement("main");
  main.innerHTML = "<div><article>旧版</article></div>";
  document.body.append(main);
});
afterEach(() => {
  page.abort();
  main.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("requires a second disk check after parsing and retries an expired version", async () => {
  call
    .mockResolvedValueOnce(changed)
    .mockResolvedValueOnce({ kind: "retry" })
    .mockResolvedValueOnce({ ...changed, revision: "c" })
    .mockResolvedValueOnce({ kind: "confirmed" });
  const { mount } = start();
  await vi.advanceTimersByTimeAsync(1000);
  expect(mount).not.toHaveBeenCalled();
  expect(call).toHaveBeenLastCalledWith("preview_refresh", {
    fileId: "file",
    action: "confirm",
    revision: "b",
  });
  await vi.advanceTimersByTimeAsync(250);
  expect(mount).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ outline: expect.any(Array) }),
    "c",
  );
  page.abort();
  await vi.advanceTimersByTimeAsync(2000);
  expect(call).toHaveBeenCalledTimes(4);
});

it("keeps old content on missing or invalid files and clears the warning after recovery", async () => {
  call
    .mockRejectedValueOnce("unavailable")
    .mockRejectedValueOnce("encoding")
    .mockResolvedValueOnce({ kind: "unchanged" });
  const { mount, warning } = start();
  await vi.advanceTimersByTimeAsync(3000);
  expect(mount).not.toHaveBeenCalled();
  expect(main.textContent).toBe("旧版");
  expect(warning.mock.calls).toEqual([
    [expect.stringContaining("移动")],
    [expect.stringContaining("UTF-8")],
    [""],
  ]);
});

it("pauses during handoff and ignores late replies after navigation", async () => {
  let resolve!: (value: unknown) => void;
  call.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const { mount, pause } = start();
  pause(true);
  await vi.advanceTimersByTimeAsync(2000);
  expect(call).not.toHaveBeenCalled();
  pause(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(call).toHaveBeenCalledTimes(1);
  page.abort();
  resolve(changed);
  await vi.advanceTimersByTimeAsync(2000);
  expect(call).toHaveBeenCalledTimes(1);
  expect(mount).not.toHaveBeenCalled();
});

it("keeps the target of an outline jump inside the scroll padding", () => {
  main.style.scrollPaddingTop = "28px";
  main.querySelector("article")!.innerHTML = '<h2 id="yw-h-title">章节</h2>';
  const title = main.querySelector("h2")!;
  vi.spyOn(title, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 28, 100, 20),
  );
  expect(position(main)).toMatchObject({ ids: [title.id], offset: 28 });
});

it("restores a surviving predecessor, falls back to progress and clamps to the end", () => {
  Object.defineProperty(main, "clientHeight", { value: 200 });
  Object.defineProperty(main, "scrollHeight", { value: 1000 });
  main.scrollTop = 400;
  main.querySelector("article")!.innerHTML =
    '<h1 id="yw-h-a">A</h1><h2 id="yw-h-b">B</h2><h2 id="yw-h-c">C</h2>';
  const [a, b, c] = main.querySelectorAll("article > *");
  for (const [el, top] of [
    [a, -350],
    [b, -25],
    [c, 120],
  ] as const)
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, top, 100, 20),
    );
  const before = position(main);
  expect(before).toEqual({
    ids: ["yw-h-a", "yw-h-b"],
    offset: -25,
    progress: 0.5,
  });
  restore(main, before, new Map([[a.id, a]]), page.signal);
  expect(main.scrollTop).toBe(75);
  restore(main, { ...before, ids: [] }, new Map(), page.signal);
  expect(main.scrollTop).toBe(400);
  restore(main, { ...before, ids: [], progress: 1.1 }, new Map(), page.signal);
  expect(main.scrollTop).toBe(800);
});
