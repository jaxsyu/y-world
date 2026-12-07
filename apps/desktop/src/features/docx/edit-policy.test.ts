import { describe, expect, it } from "vitest";
import {
  isDocxEditingAllowed,
  shouldForceReadOnlyDocx,
} from "./edit-policy";

describe("edit-policy", () => {
  it("forces read-only for unsupported hint fixture", () => {
    expect(shouldForceReadOnlyDocx("docx-unsupported-hint.docx")).toBe(true);
    expect(isDocxEditingAllowed("docx-unsupported-hint.docx")).toBe(false);
  });

  it("allows editing for normal samples", () => {
    expect(isDocxEditingAllowed("sample.docx")).toBe(true);
    expect(isDocxEditingAllowed("/tmp/docx-plain.docx")).toBe(true);
  });
});