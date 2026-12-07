import { describe, expect, it } from "vitest";
import { formatFromPath, formatLabel, toOpenedFile } from "./format";

describe("format helpers", () => {
  it("maps dto to opened file", () => {
    const file = toOpenedFile({
      fileId: "id-1",
      displayName: "a.md",
      format: "markdown",
      sizeBytes: 10,
      fingerprint: { sizeBytes: 10, sha256: "abc" },
    });
    expect(file.fileId).toBe("id-1");
    expect(formatLabel(file.format)).toBe("Markdown");
  });

  it("accepts only markdown, docx, and pdf paths", () => {
    expect(formatFromPath("/tmp/a.MD")).toBe("markdown");
    expect(formatFromPath("/tmp/a.markdown")).toBe("markdown");
    expect(formatFromPath("/tmp/a.docx")).toBe("docx");
    expect(formatFromPath("/tmp/a.pdf")).toBe("pdf");
    expect(formatFromPath("/tmp/a.doc")).toBe("unknown");
    expect(formatFromPath("/tmp/a.txt")).toBe("unknown");
  });
});