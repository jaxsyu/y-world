// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpenPreferences } from "./OpenPreferences";
import { SystemDefaults } from "./SystemDefaults";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const call = vi.mocked(invoke);
const initial = {
  markdown: { mode: "preview" },
  pdf: { mode: "edit" },
  canChooseApp: true,
};
const selected = {
  ...initial,
  markdown: { mode: "external", name: "文本编辑" },
};
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("section");
  document.body.append(host);
  root = createRoot(host);
  call.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function radio(format: string, mode: string) {
  return host.querySelector<HTMLInputElement>(
    `input[name="${format}"][value="${mode}"]`,
  )!;
}
async function render() {
  await act(async () => root.render(<OpenPreferences locale="zh-CN" />));
}

it("changes just the requested type and displays the name returned by Rust", async () => {
  call
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(selected);
  await render();
  expect(radio("markdown", "preview").checked).toBe(true);
  await act(async () => radio("markdown", "external").click());
  expect(call.mock.calls[1]).toEqual([
    "set_open_preference",
    { format: "markdown", mode: "external", prompted: true },
  ]);
  expect(host.textContent).toContain("文本编辑");
  expect(radio("markdown", "external").checked).toBe(true);
  expect(radio("pdf", "edit").checked).toBe(true);
  expect(host.textContent).toContain("直接批注");
});

it("preserves the previous app on cancel or failure and permits retry", async () => {
  call
    .mockResolvedValueOnce(selected)
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce("invalid app")
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(initial);
  await render();
  const change = host.querySelector("button")!;
  await act(async () => change.click());
  expect(host.textContent).toContain("文本编辑");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await act(async () => change.click());
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.textContent).toContain("文本编辑");
  await act(async () => radio("markdown", "preview").click());
  expect(host.textContent).not.toContain("文本编辑");
  expect(radio("markdown", "preview").checked).toBe(true);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("ignores a late focus refresh from the native picker", async () => {
  let finish!: (value: unknown) => void;
  const old = new Promise((resolve) => {
    finish = resolve;
  });
  call
    .mockResolvedValueOnce(initial)
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(selected);
  await render();
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await act(async () => radio("markdown", "external").click());
  await act(async () => finish(initial));
  expect(host.textContent).toContain("文本编辑");
});

it("retains the original options on platforms without a picker", async () => {
  call.mockResolvedValueOnce({ ...initial, canChooseApp: false });
  await act(async () => root.render(<OpenPreferences locale="en" />));
  expect(host.querySelectorAll("input")).toHaveLength(4);
  expect(host.textContent).toContain("Annotate");
});

it("shows real macOS status, requests just PDF and refreshes after cancellation", async () => {
  call
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(1)
    .mockResolvedValueOnce(3);
  await act(async () => root.render(<SystemDefaults locale="zh-CN" />));
  expect(call.mock.calls[0]).toEqual([
    "system_defaults",
    { format: undefined },
  ]);
  const button = host.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toContain("PDF");
  await act(async () => button.click());
  expect(call.mock.calls[1]).toEqual(["system_defaults", { format: "pdf" }]);
  expect(button.disabled).toBe(false);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(host.querySelector("button")).toBeNull();
  expect(call).toHaveBeenCalledTimes(3);
});

it("disables unavailable types and recovers from a failed status read", async () => {
  call.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(4);
  await act(async () => root.render(<SystemDefaults locale="en" />));
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.querySelector("button")!.disabled).toBe(true);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(host.textContent).toContain("Type unavailable");
  expect(host.querySelectorAll("button")).toHaveLength(1);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});
