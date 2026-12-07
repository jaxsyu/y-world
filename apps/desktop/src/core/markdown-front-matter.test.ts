import { describe, expect, it } from "vitest";
import {
  joinFrontMatter,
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
});