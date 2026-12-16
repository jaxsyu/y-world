import { useAppStore } from "@/app/store";
import {
  notifyEdit,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";

interface PdfSource {
  download: () => Promise<Uint8Array>;
  finishText: () => Promise<void>;
}

// EmbedPDF clears its unsaved flag on download, even for a copy or a snapshot.
// Keep the current edit until Rust acknowledges that exact version on disk.
export function createPdfSave(fileId: string, baseline: Uint8Array) {
  const state = useAppStore.getState;
  // Each confirmed operation has its own identity, even on a new branch
  // at the same undo depth. Redo is the inverse of the previous undo.
  const steps = new Map<string, { before: symbol; after: symbol }>();
  let revision = Symbol();
  let saved = revision;
  let writing = false;
  let hasSnapshot = false;
  let source: PdfSource | undefined;
  let current: Promise<number | null> | undefined;
  let saving: Promise<boolean> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function notify() {
    const edit = notifyEdit(fileId).then(
      (gen) => {
        if (source && current === edit) state().setEditGeneration(fileId, gen);
        return gen;
      },
      () => null,
    );
    return edit;
  }

  async function snapshot() {
    const reader = source;
    const edit = current;
    if (!reader || !edit) return;
    try {
      const gen = await edit;
      if (gen == null || reader !== source || edit !== current) return;
      // The Rust recovery service discards a snapshot when the bytes match
      // its baseline. An incremental export after undo need not match it.
      const clean = revision === saved;
      if (clean && !hasSnapshot) return;
      const bytes = clean ? baseline : await reader.download();
      if (
        reader !== source ||
        edit !== current ||
        writing ||
        clean !== (revision === saved)
      )
        return;
      if (!clean) hasSnapshot = true;
      await writeRecoverySnapshot(fileId, bytes, gen);
      if (clean && edit === current) hasSnapshot = false;
    } catch {
      // A failed background read must never clear the pending manual save.
    }
  }

  function updateStatus() {
    clearTimeout(timer);
    // An in-flight write may move the save point. Keep the tab protected
    // until we know which revision actually reached disk.
    if (writing) return;
    const dirty = revision !== saved;
    state().setTabDirty(fileId, dirty);
    if (dirty) timer = setTimeout(snapshot, 2000);
    else if (hasSnapshot) void snapshot();
  }

  function edited(opId?: string, undoOf?: string | null) {
    if (!source) return;
    const previous = undoOf ? steps.get(undoOf) : undefined;
    if (undoOf) steps.delete(undoOf);
    const before = revision;
    revision = previous?.after === before ? previous.before : Symbol();
    if (opId) steps.set(opId, { before, after: revision });
    current = notify();
    updateStatus();
  }

  async function persist(reader: PdfSource) {
    const reconcile = () => {
      if (reader !== source) return false;
      if (revision !== saved) state().setTabStatus(fileId, "dirty");
      updateStatus();
      return revision === saved;
    };
    try {
      // The final keystrokes may still be queued when the shortcut fires.
      await reader.finishText();
      if (reader !== source) return false;
      if (revision === saved) return true;
      if (!current) return false;
      state().setTabStatus(fileId, "saving");
      let edit = current;
      let gen = await edit;
      if (reader !== source || current !== edit) return reconcile();
      if (gen == null) {
        // Retry a rejected edit notification, never guess a generation.
        current = edit = notify();
        gen = await edit;
        if (reader !== source || current !== edit) return reconcile();
        if (gen == null) throw new Error("PDF edit unavailable");
      }
      const bytes = await reader.download();
      if (reader !== source || current !== edit) return reconcile();
      const written = revision;
      writing = true;
      const result = await saveFileBytes(fileId, bytes, gen);
      writing = false;
      if (reader !== source) return false;
      if (!result.ok) {
        if (revision === saved) return reconcile();
        if (result.error === "editGenerationMismatch") {
          if (current !== edit) return reconcile();
          // The next explicit retry must obtain a fresh generation.
          current = Promise.resolve(null);
        }
        state().setTabStatus(
          fileId,
          result.error === "conflict" ? "conflict" : "error",
        );
        updateStatus();
        return false;
      }
      if (result.stillDirty) {
        // No reliable clean point until the file service confirms a save.
        saved = Symbol();
        return reconcile();
      }
      saved = written;
      baseline = bytes;
      hasSnapshot = false;
      return reconcile();
    } catch {
      const writePending = writing;
      writing = false;
      if (reader === source) {
        if (writePending && revision === saved) return reconcile();
        state().setTabStatus(fileId, "error");
        if (revision !== saved) updateStatus();
      }
      return false;
    }
  }

  return {
    connect(reader: PdfSource) {
      source = reader;
      return () => {
        clearTimeout(timer);
        source = undefined;
      };
    },
    edited,
    save() {
      if (!source) return Promise.resolve(false);
      saving ??= persist(source).finally(() => {
        saving = undefined;
      });
      return saving;
    },
    async bytes() {
      const reader = source;
      if (!reader) return null;
      try {
        await reader.finishText();
        const edit = current;
        if (reader !== source) return null;
        const bytes = await reader.download();
        return reader === source && edit === current ? bytes : null;
      } catch {
        return null;
      }
    },
  };
}

export type PdfSave = ReturnType<typeof createPdfSave>;
