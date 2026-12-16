// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { linkKind, renderMarkdown } from "./render";
import {
  markdownOutlineFromBody,
  splitFrontMatter,
} from "@/core/markdown-front-matter";

const fixture = (file: string) =>
  readFileSync(resolve("../../fixtures", file), "utf8");
for (const file of [
  "preview.md",
  "sample-gfm.md",
  "markdown-html-mermaid.md",
]) {
  it("renders " + file, () => {
    const source = fixture(file);
    const { content, outline, frontMatter, byId } = renderMarkdown(source);
    const root = document.createElement("article");
    root.append(content);
    expect(
      outline.map(({ level, title, target }) => ({ level, title, target })),
    ).toEqual(markdownOutlineFromBody(splitFrontMatter(source).body));
    expect(root.querySelector("script,[onerror],img[src]")).toBeNull();
    for (const ref of root.querySelectorAll(
      "a[data-footnote-ref],a[data-footnote-backref]",
    )) {
      expect(byId.has(ref.getAttribute("href")!.slice(1))).toBe(true);
    }
    if (file === "preview.md") {
      expect(outline.map((x) => x.title)).toEqual(["阅读测试", "源码", "末尾"]);
      expect(
        root.querySelector("[data-footnote-ref]")?.getAttribute("title"),
      ).toContain("这是脚注正文");
      expect(root.querySelector("img")?.getAttribute("data-source")).toBe(
        encodeURI("./预览 图片.png"),
      );
      expect(root.querySelector("h3")?.textContent).toBe("HTML 标题");
      expect(root.textContent).toContain("<script>alert(1)</script>");
      expect(root.querySelector('a[href^="javascript"]')).toBeNull();
      expect(root.querySelector(".language-mermaid")?.textContent).toBe(
        "flowchart LR\n    A-->B\n",
      );
      expect(root.querySelectorAll("pre button")).toHaveLength(4);
    }
    // Ignore whitespace-only separators between GFM return links.
    const html = root.innerHTML.replace(/^ +$/gm, "");
    expect({ frontMatter, outline, html }).toMatchSnapshot();
  });
}

it("resolves repeated slug collisions, leaves unsafe HTML visible and sandboxes frames", () => {
  const { content, byId } = renderMarkdown(
    '# A\n# A\n# A-1\n\n<iframe sandbox="allow-scripts" src="https://example.com"></iframe>\n\n<div style="background:url(x)">bad</div>\n\n<img src="javascript:alert(1)">\n\n<custom>unknown</custom>',
  );
  expect([...byId.keys()]).toEqual(["yw-h-a", "yw-h-a-1", "yw-h-a-1-1"]);
  expect(content.querySelector("iframe")?.getAttribute("sandbox")).toBe("");
  expect(content.textContent).toContain("background:url(x)");
  expect(content.textContent).toContain("javascript:alert");
  expect(content.textContent).toContain("<custom>");
});

it("blocks disguised protocols and absolute links", () => {
  for (const link of [
    "file://x",
    "/tmp/doc.md",
    "%2Ftmp/doc.md",
    "//server",
    "C:\\test",
    "javascript%3Aalert",
    "java\tscript:foo",
    "data:image/png,foo",
    "ftp://x",
  ])
    expect(linkKind(link)).toBeNull();
});

it("keeps inline script contents literal and defers HTML image URLs", () => {
  const { content } = renderMarkdown(
    'before <script>![x](test.png)</script> after\n\n<img src="./图 a.png" alt="图">\n\n<div style="background: image-set(&quot;url&quot; 1x)">x</div>',
  );
  expect(content.textContent).toContain("<script>![x](test.png)</script>");
  expect(content.querySelectorAll("img")).toHaveLength(1);
  expect(content.querySelector("img")?.getAttribute("data-source")).toBe(
    "./图 a.png",
  );
  expect(content.querySelector("[src],[style]")).toBeNull();
});

it("keeps orphan footnotes and escaped source, without polluting ordinals", () => {
  const { content, outline } = renderMarkdown(
    "Setext\n===\n\n# A\n\n[^n]: ## note\n\n# B\n\n$e = mc^2$",
  );
  expect(outline.map((x) => x.id)).toEqual(["yw-h-a", "yw-h-b"]);
  expect(content.textContent).toContain("[^n]: ## note");
  expect(content.querySelector(".language-math")?.textContent).toBe(
    "$e = mc^2$\n",
  );
});
