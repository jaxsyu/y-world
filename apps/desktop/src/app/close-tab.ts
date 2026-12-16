import type { TabState } from "@/app/store";

export function tabNeedsCloseConfirmation(
  tab: Pick<TabState, "dirty" | "status">,
): boolean {
  return (
    tab.dirty ||
    tab.status === "conflict" ||
    tab.status === "error" ||
    tab.status === "saving"
  );
}

export function unsavedCloseIds(
  tabs: readonly Pick<TabState, "fileId" | "dirty" | "status">[],
): string[] {
  return tabs.filter(tabNeedsCloseConfirmation).map((tab) => tab.fileId);
}

export type AppQuitStep =
  | { kind: "ask"; fileId: string; remaining: string[] }
  | { kind: "exit" }
  | { kind: "stay" };

/** Ask once per unsaved tab, in order. Cancel leaves the app open. */
export function beginAppQuit(unsavedIds: readonly string[]): AppQuitStep {
  if (unsavedIds.length === 0) {
    return { kind: "exit" };
  }
  const [fileId, ...remaining] = unsavedIds;
  return { kind: "ask", fileId, remaining };
}

export function continueAppQuit(
  remaining: readonly string[],
  answer: "confirm" | "cancel",
): AppQuitStep {
  if (answer === "cancel") {
    return { kind: "stay" };
  }
  return beginAppQuit(remaining);
}
