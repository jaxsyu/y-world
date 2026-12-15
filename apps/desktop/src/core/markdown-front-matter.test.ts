import { describe, expect, it } from "vitest";
import {
  joinFrontMatter,
  markdownHeadingOffset,
  markdownOutlineFromBody,
  splitFrontMatter,
} from "./markdown-front-matter";

describe("splitFrontMatter", () => {
  it("roundtrips yaml block", () => {
    const raw = "---\ntitle: X\n---\n# Hi";
    const { frontMatter, body } = splitFrontMatter(raw);
    expect(frontMatter).toBe("title: X");
    expect(body).toBe("# Hi");
    expect(joinFrontMatter(frontMatter, body)).toBe(raw);
  });
});

describe("markdownOutlineFromBody", () => {
  it("extracts heading levels", () => {
    const outline = markdownOutlineFromBody("# A\n## B");
    expect(outline).toEqual([
      { level: 1, title: "A", target: "0" },
      { level: 2, title: "B", target: "1" },
    ]);
  });

  it("ignores hash comments inside fenced code", () => {
    const body = [
      "## 4. 代码块",
      "",
      "```python",
      "# Python 语法高亮测试",
      "def greet():",
      "    pass",
      "```",
      "",
      "~~~sh",
      "# Shell 语法高亮测试",
      "echo hi",
      "~~~",
      "",
      "## 5. 图片与本地资源路径",
      "",
      "    # indented code is not a heading",
    ].join("\n");
    const outline = markdownOutlineFromBody(body);
    expect(outline.map((item) => item.title)).toEqual([
      "4. 代码块",
      "5. 图片与本地资源路径",
    ]);
    expect(markdownHeadingOffset(body, 0)).toBe(0);
    expect(markdownHeadingOffset(body, 1)).toBe(body.indexOf("## 5."));
    expect(markdownHeadingOffset(body, 2)).toBeNull();
  });

  it("keeps headings after an unclosed fence out of the outline", () => {
    const outline = markdownOutlineFromBody("```\n# inside\n");
    expect(outline).toEqual([]);
  });
});
it("counts source ATX only and preserves indentation offsets and raw labels", () => {
  const body = [
    "# A",
    "",
    "<div>",
    "# HTML",
    "<h2>Hidden</h2>",
    "</div>",
    "",
    "Setext",
    "===",
    "",
    "> # Nested",
    "",
    "[^n]: # Footnote",
    "",
    "    ## more",
    "",
    "  ## **B** ###",
  ].join("\r\n");
  expect(markdownOutlineFromBody(body)).toEqual([
    { title: "A", level: 1, target: "0" },
    { title: "**B** ###", level: 2, target: "1" },
  ]);
  expect(markdownHeadingOffset(body, 1)).toBe(body.indexOf("  ## **B**"));
});
