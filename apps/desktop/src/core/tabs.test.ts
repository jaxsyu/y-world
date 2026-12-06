import { describe, expect, it } from "vitest";
import { mergeOpenedFiles } from "./tabs";
import type { OpenedFileDto } from "./format";

const dto = (id: string): OpenedFileDto => ({
  fileId: id,
  displayName: id,
  format: "markdown",
  sizeBytes: 1,
  fingerprint: { sizeBytes: 1, sha256: "abc" },
});

describe("mergeOpenedFiles", () => {
  it("appends new tabs and sets active to last opened", () => {
    const { merged, activateFileId } = mergeOpenedFiles(
      [dto("a")],
      [dto("b")],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].fileId).toBe("b");
    expect(activateFileId).toBe("b");
  });

  it("does not duplicate when fileId already open", () => {
    const { merged, activateFileId } = mergeOpenedFiles(
      [dto("a")],
      [dto("a")],
    );
    expect(merged).toHaveLength(0);
    expect(activateFileId).toBe("a");
  });
});