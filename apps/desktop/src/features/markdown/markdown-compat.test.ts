// @vitest-environment happy-dom
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  nodeViewCtx,
  preserveSourceCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { afterEach, describe, expect, it } from "vitest";
import { footnoteTooltipPlugin } from "./footnote-tooltip";
import { htmlInlinePlugin } from "./html-inline-decorations";
import { htmlMergePlugin, joinSplitHtml } from "./html-merge";
import { linkDefinitionPlugin } from "./link-definition";
import { htmlNodeView } from "./markdown-asset-client";

const editors: Editor[] = [];

afterEach(async () => {
  for (const editor of editors.splice(0)) {
    await editor.destroy();
  }
});

async function mount(markdown: string) {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown);
      ctx.set(preserveSourceCtx, true);
      ctx.update(nodeViewCtx, (views) => {
        const htmlView = [
          "html",
          htmlNodeView("file", "无法加载图片"),
        ] as (typeof views)[number];
        return [...views.filter(([id]) => id !== "html"), htmlView];
      });
    })
    .use(commonmark)
    .use(gfm)
    .use(htmlMergePlugin)
    .use(linkDefinitionPlugin)
    .use(footnoteTooltipPlugin)
    .use(htmlInlinePlugin)
    .create();
  editors.push(editor);
  return editor;
}

describe("split media html", () => {
  it("joins an audio element that the parser split around its fallback text", () => {
    const tree = {
      type: "paragraph",
      children: [
        {
          type: "html",
          value: '<audio controls src="../assets/sample-audio.wav">',
        },
        { type: "text", value: "当前环境不支持 audio 标签。" },
        { type: "html", value: "</audio>" },
      ],
    };
    joinSplitHtml(tree);
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0]).toMatchObject({
      type: "html",
      value:
        '<audio controls src="../assets/sample-audio.wav">当前环境不支持 audio 标签。</audio>',
    });
  });
});

describe("rendered compatibility syntax", () => {
  it("renders an html table and keeps the source", async () => {
    const original =
      "<table>\n  <thead>\n    <tr><th>列 A</th><th>列 B</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>内容 A1</td><td>内容 B1</td></tr>\n  </tbody>\n</table>\n";
    const editor = await mount(original);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    expect(view.dom.querySelector("td")?.textContent).toBe("内容 A1");
    expect(view.dom.textContent).not.toContain("<table>");
    expect(editor.action(getMarkdown())).toBe(original);
  });

  it("renders split audio and video tags without rewriting the path", async () => {
    const original =
      '<audio controls src="../assets/sample-audio.wav">当前环境不支持 audio 标签。</audio>\n\n<video controls width="640" src="../assets/sample-video.mp4">当前环境不支持 video 标签。</video>\n';
    const editor = await mount(original);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const audio = view.dom.querySelector("audio");
    const video = view.dom.querySelector("video");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(audio?.textContent).toContain("当前环境不支持 audio 标签。");
    expect(video?.getAttribute("width")).toBe("640");
    expect(video?.hasAttribute("controls")).toBe(true);
    const markdown = editor.action(getMarkdown());
    expect(markdown).toBe(original);
    expect(markdown).toContain("../assets/sample-audio.wav");
    expect(markdown).toContain("../assets/sample-video.mp4");
  });

  it("shows a link definition and a footnote tooltip without changing the source", async () => {
    const original =
      '- 链接引用：[Yworld][yworld-home]\n- 脚注引用：这里有一个脚注。[^note]\n\n[yworld-home]: https://example.com "Yworld test link"\n\n[^note]: 这是脚注内容，用于检查扩展语法的保留能力。\n';
    const editor = await mount(original);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    expect(view.dom.querySelector(".yw-link-def")?.textContent).toBe(
      '[yworld-home]: https://example.com "Yworld test link"',
    );
    expect(view.dom.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.com",
    );
    expect(
      view.dom.querySelector("sup.yw-footnote-ref")?.getAttribute("data-footnote"),
    ).toBe("这是脚注内容，用于检查扩展语法的保留能力。");
    expect(editor.action(getMarkdown())).toBe(original);
  });
});
