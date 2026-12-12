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
