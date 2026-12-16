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
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { afterEach, describe, expect, it } from "vitest";
import { footnoteTooltipPlugin } from "./footnote-tooltip";
import { htmlInlinePlugin } from "./html-inline-decorations";
import { htmlMergePlugin } from "./html-merge";
import { linkDefinitionPlugin } from "./link-definition";
import { looseImagePlugin } from "./loose-image";
import { htmlNodeView } from "./markdown-asset-client";

const SAMPLE = `# 标题一

一段 [链接](https://example.com/a) 和图片 ![图](./a.png)。

![说明](./我的 图片.png)

\`\`\`js
const n = 1;
\`\`\`

| 列 A | 列 B |
| --- | --- |
| 甲 | 乙 |

<script>alert(1)</script>

<span style="color: red">红字</span>

脚注。[^note]

[^note]: 脚注正文。
`;

interface Structure {
  headings: string[];
  links: string[];
  images: string[];
  codes: string[];
  cells: string[];
  scripts: number;
  spans: string[];
  footnoteVisible: boolean;
  showsScriptSource: boolean;
  showsRedText: boolean;
}

const editors: Editor[] = [];

afterEach(async () => {
  for (const editor of editors.splice(0)) {
    await editor.destroy();
  }
});

function structureOf(root: ParentNode): Structure {
  const text = (node: Element) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
  const bodyText = "textContent" in root ? (root.textContent ?? "") : "";
  return {
    headings: [...root.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(
      (node) => `${node.tagName.toLowerCase()}:${text(node)}`,
    ),
    links: [...root.querySelectorAll("a")].map(
      (node) => `${node.getAttribute("href") ?? ""}|${text(node)}`,
    ),
    images: [...root.querySelectorAll("img")].map(
      (node) => `${node.getAttribute("alt") ?? ""}|${node.getAttribute("src") ?? ""}`,
    ),
    codes: [...root.querySelectorAll("code")].map((node) => text(node)),
    cells: [...root.querySelectorAll("th,td")].map((node) => text(node)),
    scripts: root.querySelectorAll("script").length,
    spans: [...root.querySelectorAll("span")].map((node) => text(node)),
    footnoteVisible: bodyText.includes("脚注正文"),
    showsScriptSource: bodyText.includes("alert(1)"),
    showsRedText: bodyText.includes("红字"),
  };
}

function structureFromHtml(html: string): Structure {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return structureOf(doc.body);
}

async function renderHtml(sanitize: boolean): Promise<string> {
  let processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
  if (sanitize) {
    processor = processor.use(rehypeSanitize);
  }
  const file = await processor.use(rehypeStringify).process(SAMPLE);
  return String(file);
}

async function mountEditor(): Promise<Structure> {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, SAMPLE);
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
    .use(looseImagePlugin)
    .use(htmlMergePlugin)
    .use(linkDefinitionPlugin)
    .use(footnoteTooltipPlugin)
    .use(htmlInlinePlugin)
    .create();
  editors.push(editor);
  const root = editor.action((ctx) => ctx.get(editorViewCtx).dom);
  const placeholders = root.querySelectorAll("img:not([src])");
  expect(placeholders.length).toBeGreaterThan(0);
  for (const img of placeholders) {
    expect(img.matches('img.ProseMirror-separator[alt=""]')).toBe(true);
  }
  return structureOf(root);
}

describe("preview parser comparison", () => {
  it("records structural differences and does not treat the pipelines as identical", async () => {
    const editor = await mountEditor();
    const remark = structureFromHtml(await renderHtml(false));
    const sanitized = structureFromHtml(await renderHtml(true));
    const contentImages = (images: string[]) =>
      images.filter((image) => image !== "|");

    expect(editor.headings).toEqual(["h1:标题一"]);
    expect(remark.headings).toEqual(["h1:标题一", "h2:Footnotes"]);
    expect(sanitized.headings).toEqual(remark.headings);

    expect(editor.cells).toEqual(["列 A", "列 B", "甲", "乙"]);
    expect(remark.cells).toEqual(editor.cells);
    expect(sanitized.cells).toEqual(editor.cells);
    expect(editor.codes).toEqual(["const n = 1;"]);
    expect(remark.codes).toEqual(editor.codes);
    expect(sanitized.codes).toEqual(editor.codes);

    expect(editor.links).toEqual(["https://example.com/a|链接"]);
    expect(remark.links).toEqual([
      "https://example.com/a|链接",
      "#user-content-fn-note|1",
      "#user-content-fnref-note|↩",
    ]);
    expect(sanitized.links).toEqual(remark.links);

    expect(contentImages(editor.images)).toEqual([
      "图|./a.png",
      "说明|./我的 图片.png",
    ]);
    expect(editor.images.length).toBeGreaterThan(contentImages(editor.images).length);
    expect(remark.images).toEqual(["图|./a.png"]);
    expect(sanitized.images).toEqual(remark.images);

    expect(editor.scripts).toBe(0);
    expect(remark.scripts).toBe(0);
    expect(sanitized.scripts).toBe(0);
    expect(editor.showsScriptSource).toBe(true);
    expect(remark.showsScriptSource).toBe(false);
    expect(sanitized.showsScriptSource).toBe(false);
    expect(editor.spans).toContain("红字");
    expect(editor.spans).toContain("<script>alert(1)</script>");
    expect(remark.spans).toEqual([]);
    expect(sanitized.spans).toEqual([]);
    expect(editor.showsRedText).toBe(true);
    expect(remark.showsRedText).toBe(true);
    expect(sanitized.showsRedText).toBe(true);

    expect(editor.footnoteVisible).toBe(true);
    expect(remark.footnoteVisible).toBe(true);
    expect(editor).not.toEqual(remark);
    expect(sanitized).toEqual(remark);
  });
});
