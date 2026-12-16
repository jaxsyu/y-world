// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import { previewPdf } from "./pdf";
import { openReader } from "./pdf/reader";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("./pdf/reader", () => ({ openReader: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function start() {
  const controller = new AbortController();
  const status = vi.fn();
  const done = previewPdf(
    "opaque",
    document.createElement("article"),
    controller.signal,
    status,
    vi.fn(),
  );
  return { controller, status, done };
}

it("passes only a binary response to the reader, never a path or JSON", async () => {
  vi.mocked(invoke).mockResolvedValueOnce([65]);
  const { done, status } = start();
  await done;
  expect(invoke).toHaveBeenCalledWith("read_file_bytes", { fileId: "opaque" });
  expect(openReader).not.toHaveBeenCalled();
  expect(status).toHaveBeenCalledWith(expect.stringContaining("无法预览"));
});

it("reports a locked PDF without invoking the editor", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(new ArrayBuffer(8));
  vi.mocked(openReader).mockResolvedValueOnce(null);
  const { done, status } = start();
  await done;
  expect(status).toHaveBeenCalledWith(expect.stringContaining("密码"));
  expect(vi.mocked(invoke).mock.calls.map(([name]) => name)).toEqual([
    "read_file_bytes",
    "preview_signal",
    "preview_signal",
  ]);
});

it.each([true, false])(
  "ignores late IPC after navigating away or timing out (navigate=%s)",
  async (navigate) => {
    vi.useFakeTimers();
    let resolve!: (value: ArrayBuffer) => void;
    vi.mocked(invoke).mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { controller, status, done } = start();
    if (navigate) controller.abort();
    vi.advanceTimersByTime(21000);
    resolve(new ArrayBuffer(8));
    await done;
    expect(openReader).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledTimes(navigate ? 0 : 1);
    if (!navigate)
      expect(status).toHaveBeenCalledWith(expect.stringContaining("超时"));
  },
);
