import { describe, expect, it } from "vitest";
import { formatLabel, toOpenedFile } from "./format";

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
});