// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import { previewPdf } from "./pdf";
import { openReader } from "./pdf/reader";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("./pdf/reader", () => ({ openReader: vi.fn() }));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function start() {
  const controller = new AbortController();
  const status = vi.fn();
  const host = document.createElement("article");
  document.body.append(host);
  const done = previewPdf("opaque", host, controller.signal, status, vi.fn());
  return { controller, status, done, host };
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
  vi.mocked(openReader).mockImplementationOnce(async (_bytes, _signal, ask) => {
    await ask!(false);
    return null;
  });
  document.body.innerHTML =
    '<button id="edit"></button><button id="prompt-edit"></button>';
  const { done, status, host } = start();
  await vi.waitFor(() => expect(host.querySelector("input")).not.toBeNull());
  const input = host.querySelector("input")!;
  input.value = "sample";
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  expect(input.value).toBe("");
  expect(document.querySelectorAll("button:disabled")).toHaveLength(2);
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

it("suspends the timeout during user input, restarts it for unlock and keeps credentials out of IPC", async () => {
  vi.useFakeTimers();
  vi.mocked(invoke).mockResolvedValueOnce(new ArrayBuffer(8));
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.mocked(openReader).mockImplementationOnce(async (_bytes, _signal, ask) => {
    expect(await ask!(false)).toBe(" sample ");
    await pending;
    return null;
  });
  const { done, host, status } = start();
  await vi.waitFor(() => expect(host.querySelector("input")).not.toBeNull());
  const input = host.querySelector("input")!;
  expect(input.type).toBe("password");
  await vi.advanceTimersByTimeAsync(60000);
  expect(input.isConnected).toBe(true);
  input.value = " sample ";
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  expect(input.value).toBe("");
  expect(input.isConnected).toBe(false);
  await vi.advanceTimersByTimeAsync(21000);
  expect(status).toHaveBeenLastCalledWith(expect.stringContaining("超时"));
  expect(JSON.stringify(vi.mocked(invoke).mock.calls)).not.toContain("sample");
  finish();
  await done;
  expect(host.querySelectorAll(".pdf-retry")).toHaveLength(1);
});

it("clears a pending password and never restores a stale prompt after navigation", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(new ArrayBuffer(8));
  vi.mocked(openReader).mockImplementationOnce(async (_bytes, _signal, ask) => {
    expect(await ask!(true)).toBeNull();
    return null;
  });
  const { controller, host, done } = start();
  await vi.waitFor(() => expect(host.querySelector("input")).not.toBeNull());
  const input = host.querySelector("input")!;
  expect(host.textContent).toContain("密码不正确");
  input.value = "pending";
  controller.abort();
  await done;
  expect(input.value).toBe("");
  expect(host.children).toHaveLength(0);
});
