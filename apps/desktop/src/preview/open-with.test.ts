// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { populate } from "./open-with";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const preferred = { id: "a", name: "系统阅读器", isDefault: true };
const other = { id: "b", name: "<img src=x> 编辑器", isDefault: false };

function menu() {
  const root = document.createElement("div");
  const controller = new AbortController();
  const call = vi.mocked(invoke).mockReset();
  return {
    root,
    controller,
    call,
    show: () =>
      populate(root, "doc", controller.signal, (_, run) => void run()),
    buttons: () => Array.from(root.querySelectorAll("button")),
  };
}

it("shows the default first, treats app names as text and only sends IDs", async () => {
  const { root, call, show, buttons } = menu();
  call.mockResolvedValueOnce([other, preferred]).mockResolvedValue(undefined);
  await show();
  expect(call.mock.calls).toEqual([["preview_list_apps", { fileId: "doc" }]]);
  expect(root.querySelector("img")).toBeNull();
  expect(buttons().map((b) => b.textContent)).toEqual([
    preferred.name,
    other.name,
    "选择其他应用…",
  ]);
  buttons()[0].click();
  buttons()[1].click();
  expect(call.mock.calls.slice(1)).toEqual([
    ["preview_open_with", { fileId: "doc", appId: "a" }],
    ["preview_open_with", { fileId: "doc", appId: "b" }],
  ]);
});

it("does not designate a replacement default if the system app was excluded", async () => {
  const { root, call, show } = menu();
  call.mockResolvedValueOnce([other]);
  await show();
  expect(root.querySelector("small")?.textContent).toBe("兼容应用");
  expect(root.textContent).not.toContain("系统默认");
});

it.each(["empty", "failed"])(
  "keeps the picker for a %s list and stops on cancel",
  async (state) => {
    const { root, call, show, buttons } = menu();
    if (state === "empty") call.mockResolvedValueOnce([]);
    else call.mockRejectedValueOnce(new Error());
    call.mockResolvedValueOnce(false);
    await show();
    expect(root.textContent).toContain(
      state === "empty" ? "未找到" : "无法获取",
    );
    expect(buttons()).toHaveLength(1);
    buttons()[0].click();
    await Promise.resolve();
    expect(call.mock.calls.slice(1)).toEqual([
      ["preview_choose_app", { fileId: "doc" }],
    ]);
  },
);

it("ignores a late list response after closing the menu or switching documents", async () => {
  const { root, call, show, controller } = menu();
  call.mockResolvedValueOnce([preferred]);
  const pending = show();
  controller.abort();
  root.textContent = "下一份文档";
  await pending;
  expect(root.textContent).toBe("下一份文档");
});
