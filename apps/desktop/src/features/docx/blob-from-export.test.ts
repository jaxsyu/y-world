import { describe, expect, it } from "vitest";
import { docxBlobToUint8Array } from "./blob-from-export";

describe("docxBlobToUint8Array", () => {
  it("copies blob bytes", async () => {
    const data = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const blob = new Blob([data], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const out = await docxBlobToUint8Array(blob);
    expect(Array.from(out)).toEqual(Array.from(data));
  });
});