// @vitest-environment happy-dom
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx, nodeViewCtx } from "@milkdown/kit/core";
import { listenerConfigCtx } from "@milkdown/kit/plugin/listener";
import { undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, describe, expect, it } from "vitest";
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
});
