import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export function connectDock(create: () => Promise<void>) {
  let stop: (() => void) | undefined;
  let disposed = false;
  let pending = Promise.resolve();
  // A cold main window can miss the event. Subscribe first, then drain the
  // native queue once on mount and again after each wake.
  const drain = () => {
    pending = pending
      .then(async () => {
        if (disposed) return;
        const actions = await invoke<string[]>("take_dock_actions");
        for (const action of actions) {
          if (action === "new") await create();
        }
      })
      .catch(() => {});
  };
  void listen("dock-action", drain, { target: "main" }).then((unlisten) => {
    if (disposed) return unlisten();
    stop = unlisten;
    drain();
  });
  return () => {
    disposed = true;
    stop?.();
  };
}

export function syncDockTabs(ids: string[], english: boolean) {
  return invoke("sync_dock_tabs", { fileIds: ids, english });
}
