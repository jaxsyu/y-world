// @vitest-environment happy-dom
import { Crepe } from "@milkdown/crepe";
import { setCodeMirrorTheme } from "@milkdown/crepe/feature/code-mirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { editorViewCtx, nodeViewCtx } from "@milkdown/kit/core";
import { listenerConfigCtx } from "@milkdown/kit/plugin/listener";
import { undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { looseImagePlugin } from "./loose-image";
import {
  applyMarkdownUpdate,
  loadMarkdown,
  MARKDOWN_SYNC_ORIGIN,
} from "./markdown-dirty";

const editors: Crepe[] = [];

afterEach(() => {
  for (const editor of editors.splice(0)) {
    void editor.destroy();
  }
});

async function mount(markdown: string, proxy?: (url: string) => string) {
  const root = document.createElement("div");
  document.body.append(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: true,
    features: {
      [Crepe.Feature.AI]: false,
    },
    featureConfigs: proxy
      ? {
          [Crepe.Feature.ImageBlock]: {
            proxyDomURL: (url) => proxy(url),
          },
        }
      : undefined,
  });
  editors.push(crepe);
  crepe.editor.use(looseImagePlugin).config((ctx) => {
    ctx.update(listenerConfigCtx, (value) => ({ ...value, debounce: 0 }));
    ctx.update(nodeViewCtx, (views) => views);
  });
  await crepe.create();
  return crepe;
}

describe("crepe editing session", () => {
  it("does not dirty an opened document, and undo returns to clean", async () => {
    const original = "# 标题\n\n保持不动的段落。\n\n- 列表项\n";
    const crepe = await mount(original);
    expect(crepe.getMarkdown()).toBe(original);
    let state = loadMarkdown(original);
    expect(state.dirty).toBe(false);

    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)),
    );
    state = applyMarkdownUpdate(state, crepe.getMarkdown());
    expect(state.dirty).toBe(false);

    view.dispatch(view.state.tr.insertText("改", 1));
    const edited = crepe.getMarkdown();
    state = applyMarkdownUpdate(state, edited);
    expect(state.dirty).toBe(true);
    expect(edited).toContain("改");
    expect(edited).toContain("保持不动的段落。");
    expect(edited).toContain("- 列表项");

    undo(view.state, view.dispatch);
    const restored = crepe.getMarkdown();
    state = applyMarkdownUpdate(state, restored);
    expect(restored).toBe(original);
    expect(state.dirty).toBe(false);
  });

  it("loads an image through a display url and leaves the markdown path unchanged", async () => {
    const original = "段落\n\n![说明](./图片/我的 图片.png)\n";
    const crepe = await mount(original, (url) => `proxied:${url}`);
    expect(crepe.getMarkdown()).toBe(original);
    const html = document.body.innerHTML;
    expect(html).toContain("proxied:");
    expect(html).toContain("我的 图片.png");
    expect(crepe.getMarkdown()).not.toContain("proxied:");
  });

  it("keeps another document clean while this one is edited", async () => {
    const first = await mount("# 一\n");
    const second = await mount("# 二\n");
    const view = first.editor.action((ctx) => ctx.get(editorViewCtx));
    view.dispatch(view.state.tr.insertText("x", 1));
    const firstState = applyMarkdownUpdate(
      loadMarkdown("# 一\n"),
      first.getMarkdown(),
    );
    const secondState = applyMarkdownUpdate(
      loadMarkdown("# 二\n"),
      second.getMarkdown(),
      [MARKDOWN_SYNC_ORIGIN],
    );
    expect(firstState.dirty).toBe(true);
    expect(second.getMarkdown()).toBe("# 二\n");
    expect(secondState.dirty).toBe(false);
  });

  it("opens mermaid and latex blocks in preview and leaves other code visible", async () => {
    Object.defineProperty(document, "compatMode", {
      configurable: true,
      get: () => "CSS1Compat",
    });
    class ImmediateObserver {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [];
    }
    vi.stubGlobal("IntersectionObserver", ImmediateObserver);
    const root = document.createElement("div");
    document.body.append(root);
    const original =
      "```ts\nconst answer = 42;\n```\n\n```mermaid\nflowchart TD\n    A-->B\n```\n\n```latex\nE = mc^2\n```\n";
    const crepe = new Crepe({
      root,
      defaultValue: original,
      preserveSource: true,
      features: { [Crepe.Feature.AI]: false },
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: {
          previewOnlyByDefault: true,
          renderPreview: (language: string) =>
            language.toLowerCase() === "mermaid" ? "<p>diagram</p>" : null,
        },
      },
    });
    editors.push(crepe);
    await crepe.create();
    const blocks = [...root.querySelectorAll(".milkdown-code-block")];
    const hostOf = (language: string) => {
      const block = blocks.find((node) =>
        node.textContent?.toLowerCase().includes(language),
      );
      return block?.querySelector(".codemirror-host");
    };
    expect(hostOf("const")?.classList.contains("hidden")).toBe(false);
    expect(hostOf("flowchart")?.classList.contains("hidden")).toBe(true);
    expect(hostOf("mc^2")?.classList.contains("hidden")).toBe(true);
    expect(crepe.getMarkdown()).toBe(original);
  });

  it("switches the code block theme without changing markdown or dirty state", async () => {
    const original = "```ts\nconst answer = 42;\n```\n";
    const crepe = await mount(original);
    let state = loadMarkdown(original);
    crepe.editor.action(setCodeMirrorTheme(oneDark));
    state = applyMarkdownUpdate(state, crepe.getMarkdown());
    expect(crepe.getMarkdown()).toBe(original);
    expect(state.dirty).toBe(false);
    crepe.editor.action(setCodeMirrorTheme([]));
    state = applyMarkdownUpdate(state, crepe.getMarkdown());
    expect(crepe.getMarkdown()).toBe(original);
    expect(state.dirty).toBe(false);
  });
});
