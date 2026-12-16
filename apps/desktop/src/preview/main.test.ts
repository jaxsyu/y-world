// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import * as extensions from "./extensions";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

it("boots via the preview handshake, searches across markup and clears on navigation", async () => {
  const frames: FrameRequestCallback[] = [];
  const raf = vi
    .spyOn(window, "requestAnimationFrame")
    .mockImplementation((fn) => frames.push(fn));
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k),
    setItem: (k: string, v: string) => storage.set(k, v),
  });
  const html = readFileSync("preview.html", "utf8");
  // happy-dom omits the standards-mode flag KaTeX checks on import.
  expect(html).toMatch(/^<!doctype html>/i);
  Object.defineProperty(document, "compatMode", {
    value: "CSS1Compat",
    configurable: true,
  });
  document.body.innerHTML = html.split("<body>")[1].split("<script")[0];
  const calls = vi.mocked(invoke);
  calls.mockImplementation(async (name, args) => {
    switch (name) {
      case "spike_mode":
        throw new Error("production");
      case "preview_ready":
        return { fileId: "one", prompt: true };
      case "get_file_meta":
        return {
          format:
            (args as { fileId: string }).fileId === "one" ? "markdown" : "pdf",
          displayName: "doc",
        };
      case "preview_prompt":
        return true;
      case "preview_refresh":
        return {
          kind: "content",
          revision: "v1",
          text: readFileSync("../../fixtures/preview.md", "utf8"),
        };
      case "preview_navigate":
        return {
          fileId: "two",
          canBack: true,
          canForward: false,
          fragment: "",
          focused: false,
        };
      default:
        return undefined;
    }
  });
  const scheduled = vi.spyOn(extensions, "scheduleExtensions");
  await import("./main");
  await vi.waitFor(() =>
    expect(calls).toHaveBeenCalledWith("preview_show", { reason: "signal" }),
  );
  expect(calls).not.toHaveBeenCalledWith("preview_navigate", expect.anything());
  const get = (id: string) => document.getElementById(id)!;
  expect(get("prompt").hidden).toBe(true);
  expect(calls).not.toHaveBeenCalledWith("preview_prompt", expect.anything());
  expect(frames).toHaveLength(1);
  frames[0](0);
  raf.mockRestore();
  await vi.waitFor(() => expect(get("prompt").hidden).toBe(false));
  expect(get("question").textContent).toContain("Markdown");
  expect((get("front") as HTMLDetailsElement).open).toBe(false);
  document.querySelector<HTMLButtonElement>('[data-choice="later"]')!.click();
  await vi.waitFor(() => expect(get("prompt").hidden).toBe(true));
  expect(calls).toHaveBeenCalledWith("preview_prompt", {
    fileId: "one",
    choice: "later",
  });
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "f", metaKey: true }),
  );
  const input = get("query") as HTMLInputElement;
  input.value = "跨元素文字";
  input.dispatchEvent(new Event("input"));
  expect(get("count").textContent).toBe("1 / 2");
  get("next").click();
  expect(get("count").textContent).toBe("2 / 2");
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue();
  const diagram = document.querySelector(".language-mermaid")!;
  const [, blocks, signal, update] = scheduled.mock.calls[0];
  expect(blocks.map(({ input }) => input.kind)).toEqual([
    "mermaid",
    "math",
    "code",
  ]);
  update(() => {
    expect(document.querySelector("mark[data-find]")).toBeNull();
    diagram.textContent = "changed by a renderer";
  });
  expect(get("count").textContent).toBe("2 / 2");
  await vi.waitFor(() => expect(diagram.closest("figure")).toBeTruthy());
  await vi.waitFor(() => {
    expect(
      document.querySelector(".language-math .katex-display"),
    ).toBeTruthy();
    expect(
      document.querySelector(".language-js .hljs-keyword")?.textContent,
    ).toBe("const");
  });
  expect(get("count").textContent).toBe("2 / 2");
  diagram
    .closest("figure")!
    .querySelector<HTMLButtonElement>("figcaption button:last-child")!
    .click();
  expect(writeText).toHaveBeenCalledWith("flowchart LR\n    A-->B");
  writeText.mockRestore();
  const old = document.querySelector("article p")!;
  expect(old.querySelectorAll("mark").length).toBe(4);
  get("plus").click();
  expect(localStorage.getItem("yw-preview-zoom")).toBe("110");
  get("reset").click();
  let reject!: () => void;
  calls.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  get("edit").click();
  get("edit").click();
  expect(
    calls.mock.calls.filter(([name]) => name === "open_in_editor"),
  ).toHaveLength(1);
  expect(calls).toHaveBeenCalledWith("open_in_editor", { fileId: "one" });
  (get("forward") as HTMLButtonElement).disabled = false;
  get("forward").click();
  expect(calls).not.toHaveBeenCalledWith("preview_navigate", expect.anything());
  reject();
  await vi.waitFor(() =>
    expect((get("edit") as HTMLButtonElement).disabled).toBe(false),
  );
  expect(get("notice").textContent).toContain("预览窗口仍在");
  expect(old.isConnected).toBe(true);
  calls.mockResolvedValueOnce({ focused: true });
  get("forward").click();
  await vi.waitFor(() =>
    expect(calls).toHaveBeenCalledWith(
      "preview_navigate",
      expect.objectContaining({ action: "forward" }),
    ),
  );
  await Promise.resolve();
  expect(old.isConnected).toBe(true);
  expect(get("search").hidden).toBe(false);
  expect(signal.aborted).toBe(false);
  get("forward").click();
  await vi.waitFor(() => expect(get("status").textContent).toContain("PDF"));
  // The loading message appears before the lazy PDF modules finish using the DOM.
  await vi.dynamicImportSettled();
  expect(calls).toHaveBeenCalledWith("read_file_bytes", { fileId: "two" });
  expect(signal.aborted).toBe(true);
  scheduled.mockRestore();
  expect(old.querySelector("mark")).toBeNull();
  expect(get("search").hidden).toBe(true);
  expect(get("edit").textContent).toBe("进入批注");
  expect(get("outline").hidden).toBe(true);
  vi.unstubAllGlobals();
});
