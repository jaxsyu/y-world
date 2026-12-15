import { describe, expect, it } from "vitest";
import {
  beginAppQuit,
  continueAppQuit,
  tabNeedsCloseConfirmation,
  unsavedCloseIds,
} from "./close-tab";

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

describe("app quit", () => {
  const tabs = [
    { fileId: "clean", dirty: false, status: "clean" as const },
    { fileId: "dirty", dirty: true, status: "dirty" as const },
    { fileId: "conflict", dirty: false, status: "conflict" as const },
  ];

  it("asks for each unsaved tab, then exits", () => {
    expect(unsavedCloseIds(tabs)).toEqual(["dirty", "conflict"]);
    const first = beginAppQuit(unsavedCloseIds(tabs));
    expect(first).toEqual({
      kind: "ask",
      fileId: "dirty",
      remaining: ["conflict"],
    });
    const second = continueAppQuit(["conflict"], "confirm");
    expect(second).toEqual({
      kind: "ask",
      fileId: "conflict",
      remaining: [],
    });
    expect(continueAppQuit([], "confirm")).toEqual({ kind: "exit" });
  });

  it("exits immediately when every tab is clean", () => {
    expect(beginAppQuit([])).toEqual({ kind: "exit" });
  });

  it("stays open when the user cancels", () => {
    expect(continueAppQuit(["conflict"], "cancel")).toEqual({ kind: "stay" });
  });
});