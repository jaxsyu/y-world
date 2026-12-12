import { describe, expect, it } from "vitest";
import { tabNeedsCloseConfirmation } from "./close-tab";

describe("tabNeedsCloseConfirmation", () => {
  it("asks before closing dirty, conflict, error, or saving tabs", () => {
    expect(tabNeedsCloseConfirmation({ dirty: false, status: "clean" })).toBe(
      false,
    );
    expect(tabNeedsCloseConfirmation({ dirty: true, status: "dirty" })).toBe(
      true,
    );
    expect(
      tabNeedsCloseConfirmation({ dirty: false, status: "conflict" }),
    ).toBe(true);
    expect(tabNeedsCloseConfirmation({ dirty: false, status: "error" })).toBe(
      true,
    );
    expect(tabNeedsCloseConfirmation({ dirty: false, status: "saving" })).toBe(
      true,
    );
  });
});