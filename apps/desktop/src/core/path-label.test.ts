import { describe, expect, it } from "vitest";
import { parentFolderName, splitFileName } from "./path-label";

describe("path labels", () => {
  it("reads the parent folder name", () => {
    expect(parentFolderName("/Users/yu/Work/notes.md")).toBe("Work");
    expect(parentFolderName("C:\\Docs\\a.docx")).toBe("Docs");
    expect(parentFolderName("notes.md")).toBe("");
  });

  it("keeps the extension separate from the stem", () => {
    expect(splitFileName("quarterly.report.docx")).toEqual({
      stem: "quarterly.report",
      ext: ".docx",
    });
    expect(splitFileName("README")).toEqual({ stem: "README", ext: "" });
  });
});