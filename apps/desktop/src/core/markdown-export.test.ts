import { describe, expect, it } from "vitest";
import { markdownToExportHtml } from "./markdown-export";

describe("markdownToExportHtml", () => {
  it("escapes raw html", () => {
    const out = markdownToExportHtml("<script>", null, "t");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
  });
});