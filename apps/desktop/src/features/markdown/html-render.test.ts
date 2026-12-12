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
import { TextSelection } from "@milkdown/kit/prose/state";
import { getMarkdown } from "@milkdown/kit/utils";
import { afterEach, describe, expect, it } from "vitest";
import { htmlInlinePlugin } from "./html-inline-decorations";
import { buildSafeHtml, readInlineHtmlTag } from "./html-policy";
import { htmlNodeView } from "./markdown-asset-client";

const editors: Editor[] = [];

afterEach(async () => {
  for (const editor of editors.splice(0)) {
    await editor.destroy();
  }
});

function renderHtml(value: string) {
  const spec = htmlNodeView("file", "无法加载图片");
  return spec(
    { attrs: { value } } as never,
    {} as never,
    () => 0,
    [],
    {} as never,
  );
}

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
    .use(htmlInlinePlugin)
    .create();
  editors.push(editor);
  return editor;
}

describe("safe html fragments", () => {
  it("renders allowlisted layout, media, and sandboxed iframes", () => {
    const source =
      '<video controls width="640" src="../assets/sample-video.mp4"></video>';
    const video = buildSafeHtml(source);
    expect(source).toContain("../assets/sample-video.mp4");
    expect(video?.media[0]?.src).toBe("../assets/sample-video.mp4");
    expect(video?.media[0]?.element.getAttribute("src")).toBeNull();
    expect(video?.media[0]?.element.hasAttribute("controls")).toBe(true);

    const box = buildSafeHtml(
      '<div style="color: #2563eb; background: url(javascript:alert(1))"><h3>标题</h3><p>文字</p></div>',
    );
    const div = box?.fragment.querySelector("div");
    expect(div?.querySelector("h3")?.textContent).toBe("标题");
    expect(div?.getAttribute("style")).toBe("color: #2563eb");

    const frame = buildSafeHtml(
      '<iframe src="https://example.com/embed" sandbox="allow-scripts"></iframe>',
    );
    const iframe = frame?.fragment.querySelector("iframe");
    expect(iframe?.getAttribute("sandbox")).toBe("");
    expect(iframe?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe?.getAttribute("src")).toContain("https://example.com/embed");

    const details = buildSafeHtml(
      "<details><summary>展开</summary><p>内部</p></details>",
    );
    expect(details?.fragment.querySelector("summary")?.textContent).toBe(
      "展开",
    );

    const table = buildSafeHtml(
      "<table><thead><tr><th>列 A</th><th colspan=\"2\">列 B</th></tr></thead><tbody><tr><td>内容 A1</td><td>内容 B1</td></tr></tbody></table>",
    );
    expect(table?.fragment.querySelector("th")?.textContent).toBe("列 A");
    expect(table?.fragment.querySelector("th[colspan='2']")).not.toBeNull();
    expect(table?.fragment.querySelector("td")?.textContent).toBe("内容 A1");
  });

  it("keeps unsafe or unsupported html as source", () => {
    expect(buildSafeHtml("<script>alert(1)</script>")).toBeNull();
    expect(buildSafeHtml('<div onclick="alert(1)">文字</div>')).toBeNull();
    expect(
      buildSafeHtml('<iframe src="javascript:alert(1)"></iframe>'),
    ).toBeNull();
    expect(buildSafeHtml('<img src="javascript:alert(1)" alt="x">')).toBeNull();
    expect(
      buildSafeHtml('<table onclick="alert(1)"><tr><td>A</td></tr></table>'),
    ).toBeNull();
    expect(buildSafeHtml("<!-- Yworld source-fidelity marker -->")).toBeNull();
    expect(readInlineHtmlTag('<span onclick="alert(1)">')).toEqual({
      role: "unsafe",
    });
    expect(readInlineHtmlTag('<span style="color: #2563eb;">')).toEqual({
      role: "open",
      tag: "span",
      style: "color: #2563eb",
    });

    const source = renderHtml('<div onclick="alert(1)">文字</div>');
    expect(source.dom.textContent).toContain("onclick");
    expect(source.dom.querySelector("div")).toBeNull();
  });
});

describe("inline html decorations", () => {
  it("styles paired inline tags and still serializes the original markdown", async () => {
    const original =
      '这是 <span style="color: #2563eb;">蓝色 span</span> 和 <kbd>Cmd</kbd>。\n\n<script>alert(1)</script>\n';
    const editor = await mount(original);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    expect(view.dom.querySelector(".yw-html-span")?.textContent).toContain(
      "蓝色",
    );
    expect(view.dom.querySelector(".yw-html-kbd")?.textContent).toBe("Cmd");
    expect(
      view.dom.querySelectorAll(".yw-html-tag").length,
    ).toBeGreaterThanOrEqual(4);
    expect(view.dom.textContent).toContain("<script>alert(1)</script>");
    expect(editor.action(getMarkdown())).toBe(original);

    let pos = 0;
    view.state.doc.descendants((node, position) => {
      if (node.isText && node.text?.includes("蓝色")) {
        pos = position + node.text.indexOf("蓝色");
      }
    });
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)),
    );
    view.dispatch(view.state.tr.insertText("X", pos));
    const edited = editor.action(getMarkdown());
    expect(edited).toContain("<span");
    expect(edited).toContain("</span>");
    expect(edited).toContain("X蓝色");
    expect(edited).toContain("<script>alert(1)</script>");
  });
});
