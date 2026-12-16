import { useAppStore } from "./store";
import {
  editorHandoffFailed,
  editorPainted,
  getFileMeta,
  takeEditorHandoff,
} from "@/services/file-service";

type Transfer = {
  id: string;
  created: boolean;
  settling: boolean;
};

// Rust issues a unique read-only id per attempt. Wakeups carry no authority.
// Only one temporary tab loads at a time so an incoming request cannot take
// focus away from a document that has not finished opening.
export class EditorHandoff {
  private current?: Transfer;
  private claiming = false;
  private again = false;

  constructor(private readonly loading: (id: string | null) => void) {}

  async wake() {
    if (this.current) return;
    if (this.claiming) {
      this.again = true;
      return;
    }
    this.claiming = true;
    let id;
    try {
      id = await takeEditorHandoff();
    } catch {
      // No shell in the browser.
    } finally {
      this.claiming = false;
    }
    const again = this.again;
    this.again = false;
    if (!id) {
      if (again) void this.wake();
      return;
    }
    const transfer = { id, created: false, settling: false };
    this.current = transfer;
    try {
      const meta = await getFileMeta(id);
      if (this.current !== transfer) return;
      const state = useAppStore.getState();
      if (meta.fileId !== id || state.tabs.some((tab) => tab.fileId === id)) {
        await this.report(id, false);
        return;
      }
      transfer.created = true;
      this.loading(id);
      state.addOpened([meta]);
    } catch {
      await this.report(id, false);
    }
  }

  checkActive = () => {
    const transfer = this.current;
    if (
      transfer?.created &&
      useAppStore.getState().activeFileId !== transfer.id
    ) {
      // A close can race an acknowledgement in flight. Rust decides which
      // operation won, and ignores cancellation after a committed transfer.
      if (transfer.settling) {
        void editorHandoffFailed(transfer.id).catch(() => {});
      } else {
        void this.report(transfer.id, false);
      }
    }
  };

  async report(id: string, ready: boolean) {
    const transfer = this.current;
    if (!transfer || transfer.id !== id || transfer.settling) return;
    transfer.settling = true;
    const state = useAppStore.getState();
    if (
      ready &&
      transfer.created &&
      state.activeFileId === id &&
      state.tabs.some((tab) => tab.fileId === id)
    ) {
      try {
        await editorPainted(id);
        this.finish(transfer, true);
        return;
      } catch {
        // A timeout or closed preview invalidates even a late successful load.
      }
    }
    await editorHandoffFailed(id).catch(() => {});
    this.finish(transfer, false);
  }

  cancel(id: string) {
    if (this.current?.id === id) this.finish(this.current, false);
  }

  private finish(transfer: Transfer, committed: boolean) {
    if (this.current !== transfer) return;
    this.current = undefined;
    if (!committed && transfer.created) {
      useAppStore.getState().closeTab(transfer.id);
    }
    this.loading(null);
    void this.wake();
  }
}

// Ordinary opens and links to existing editors have no preview to release.
export async function focusEditor(id: string) {
  const state = useAppStore.getState();
  if (state.tabs.some((tab) => tab.fileId === id)) {
    state.setActive(id);
    return;
  }
  const meta = await getFileMeta(id);
  state.addOpened([meta]);
}
