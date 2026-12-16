// @vitest-environment happy-dom
import { CrepeBuilder } from "@milkdown/crepe/builder";
import { codeMirror } from "@milkdown/crepe/feature/code-mirror";
import { latex } from "@milkdown/crepe/feature/latex";
import { editorViewCtx } from "@milkdown/kit/core";
import { expect, it, vi } from "vitest";
import { htmlMergePlugin } from "@/features/markdown/html-merge";
import { markdownOutlineFromBody } from "@/core/markdown-outline";
import { renderMarkdown } from "./render";

// happy-dom omits compatMode. The production preview and editor use <!doctype html>.
vi.hoisted(() =>
  Object.defineProperty(document, "compatMode", {
    value: "CSS1Compat",
    configurable: true,
  }),
);

it("compares the product with Crepe's actual LaTeX nodes and unchanged source", async () => {
  const block = "$$\nx_1 + x_2\n\ny^2\n$$";
  const source = [
    "# 开始",
    "前 $a*b*c$ 与 $u\n+v$ 后",
    block,
    "价格 $5 and $10、$x$2",
    "<div>\n\n**文字**\n\n</div>",
    "## 末尾",
  ].join("\n\n");
  const crepe = new CrepeBuilder({ defaultValue: source, preserveSource: true })
    .addFeature(codeMirror)
    .addFeature(latex);
  crepe.editor.use(htmlMergePlugin);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    const math: string[] = [];
    view.state.doc.descendants((node) => {
      if (node.type.name === "math_inline") math.push(node.attrs.value);
      if (node.type.name === "code_block" && node.attrs.language === "LaTeX")
        math.push(node.textContent);
    });
    expect(math).toEqual(["a*b*c", "u\n+v", "x_1 + x_2\n\ny^2"]);
    expect(view.dom.textContent).toContain("价格 $5 and $10、$x$2");
    expect(view.dom.querySelector("strong")?.textContent).toBe("文字");
    expect(crepe.getMarkdown()).toBe(source);
    const { content, outline } = renderMarkdown(source);
    expect(
      outline.map(({ level, title, target }) => ({ level, title, target })),
    ).toEqual(markdownOutlineFromBody(source));
    expect(content.querySelector("pre code")?.textContent).toBe(block + "\n");
    expect(
      Array.from(
        content.querySelectorAll("span[data-math]"),
        (x) => x.textContent,
      ),
    ).toEqual(math.slice(0, 2).map((x) => "$" + x + "$"));
    expect(content.textContent).toContain("价格 $5 and $10、$x$2");
    expect(content.querySelector("div strong")?.textContent).toBe("文字");
  } finally {
    await crepe.destroy();
  }
});

it("keeps adjacent prose, markup, dollars and code separate from math", () => {
  const source = [
    "前 **粗体**\n$$\na_b\n\nb_c\n$$\n后 *斜体*",
    "行内 $$x+y$$ 和 $\\alpha + \\$5$，再 $z$。",
    "\\$5 和 \\$10、$ x$、$x $、$x$2、$5-$10、`$code$`",
    "```txt\n$$\ncode\n$$\n```",
    "    $code$",
    "$$\n未闭合",
    "# 标题",
    "保留正文",
  ].join("\n\n");
  const { content, outline } = renderMarkdown(source);
  expect(
    Array.from(
      content.querySelectorAll("pre .language-math"),
      (el) => el.textContent,
    ),
  ).toEqual(["$$\na_b\n\nb_c\n$$\n"]);
  expect(
    Array.from(content.querySelectorAll("[data-math]"), (el) => el.textContent),
  ).toEqual(["$$x+y$$", "$\\alpha + \\$5$", "$z$"]);
  expect(content.querySelector("strong")?.textContent).toBe("粗体");
  expect(content.querySelector("em")?.textContent).toBe("斜体");
  expect(content.textContent).toContain("$5 和 $10");
  expect(content.textContent).toContain("未闭合");
  expect(content.textContent).toContain("保留正文");
  expect(outline.map((x) => x.id)).toEqual(["yw-h-标题"]);
});

it("rebuilds nested split containers without counting HTML headings", () => {
  const source =
    '# A\n\n<details open>\n<summary>展开</summary>\n\n<div style="color:red">\n\n**内容**\n\n<h2>装饰</h2>\n\n</div>\n\n</details>\n\n## B';
  const { content, outline } = renderMarkdown(source);
  expect(content.querySelector("details[open] > summary")?.textContent).toBe(
    "展开",
  );
  expect(content.querySelector("details div[style] strong")?.textContent).toBe(
    "内容",
  );
  expect(content.querySelector("[data-html-heading]")?.textContent).toBe(
    "装饰",
  );
  expect(outline.map((x) => [x.id, x.target])).toEqual([
    ["yw-h-a", "0"],
    ["yw-h-b", "1"],
  ]);
});

it.each(["div onclick='bad()'", "unknown", "div style='background:url(x)'"])(
  "keeps rejected %s containers inert",
  (tag) => {
    const literal =
      "<" +
      tag +
      ">\n\n![x](a.png) [link](other.md)\n\n<script>bad()</script>\n\n</" +
      tag.split(" ")[0] +
      ">";
    const { content } = renderMarkdown(literal + "\n\n# 后文");
    expect(content.querySelector("img,script,a,[style],[onclick]")).toBeNull();
    expect(content.querySelector("[data-html-source]")?.textContent).toBe(
      literal,
    );
    expect(content.querySelector("h1")?.textContent).toBe("后文");
  },
);

it("does not activate nested markup inside rejected inline tags or swallow text after unmatched tags", () => {
  const { content } = renderMarkdown(
    '前 <span onclick="x">![img](x.png)</span> 后\n\n<div>\n\n正文 **继续**',
  );
  expect(content.querySelector("img")).toBeNull();
  expect(content.textContent).toContain(
    '<span onclick="x">![img](x.png)</span>',
  );
  expect(content.textContent).toContain("<div>");
  expect(content.querySelector("strong")?.textContent).toBe("继续");
});

it("preserves original ordinals and orphan notes when a rejected range becomes literal", () => {
  const { content, outline } = renderMarkdown(
    "# A\n\n<div onclick='bad()'>\n\n# Hidden\n\n引用[^x]\n\n</div>\n\n## B\n\n[^x]: 仍有内容",
  );
  expect(outline.map((x) => [x.title, x.target, x.id])).toEqual([
    ["A", "0", "yw-h-a"],
    ["B", "2", "yw-h-b"],
  ]);
  expect(content.textContent).toContain("# Hidden");
  expect(content.textContent).toContain("[^x]: 仍有内容");
});

it("does not reinterpret code as live HTML and defers allowed images inside split containers", () => {
  const { content } = renderMarkdown(
    '<div>\n\n<img src="ok.png">\n\n</div>\n\n<table>\n\n`<img src="bad.png">`\n\n</table>',
  );
  expect(content.querySelectorAll("img")).toHaveLength(1);
  expect(content.querySelector("img")?.getAttribute("data-source")).toBe(
    "ok.png",
  );
  expect(content.querySelector("[src]")).toBeNull();
  expect(content.textContent).toContain("bad.png");
});

it("retains math in styled text and CRLF blocks, and leaves malformed delimiters literal", () => {
  const block = "$$\r\na_1\r\n\r\nb_2\r\n$$";
  const { extensions, content } = renderMarkdown(
    "**$x$** 和 `$z$` 以及 $a\r\n+b$\r\n\r\n" +
      block +
      "\r\n\r\n$bad\n\n$$broken\n\n# 正文",
  );
  expect(extensions.map((x) => x.input.source)).toEqual([
    "$x$",
    "$a\r\n+b$",
    block,
  ]);
  expect(content.textContent).toContain("$bad");
  expect(content.textContent).toContain("$$broken");
  expect(content.querySelector("h1")?.textContent).toBe("正文");
});
