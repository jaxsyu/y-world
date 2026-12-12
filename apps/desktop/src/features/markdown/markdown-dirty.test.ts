import { describe, expect, it } from "vitest";
import {
  applyMarkdownUpdate,
  isMarkdownDirty,
  loadMarkdown,
  markSaved,
  noteSelection,
} from "./markdown-dirty";

describe("markdown dirty state", () => {
  it("stays clean through load, selection, and an unchanged update", () => {
    const loaded = loadMarkdown("# Title\n");
    expect(loaded.dirty).toBe(false);
    expect(noteSelection(loaded)).toEqual(loaded);
    const same = applyMarkdownUpdate(loaded, "# Title\n", [undefined]);
    expect(same.dirty).toBe(false);
  });

  it("becomes dirty on a real edit and clean again after undo", () => {
    const loaded = loadMarkdown("# Title\n\n- keep\n");
    const edited = applyMarkdownUpdate(loaded, "# Title\n\n- changed\n", [
      undefined,
    ]);
    expect(edited.dirty).toBe(true);
    const undone = applyMarkdownUpdate(edited, loaded.baseline, [undefined]);
    expect(undone.dirty).toBe(false);
    expect(undone.markdown).toBe(loaded.baseline);
  });

  it("adopts programmatic updates as the new clean baseline", () => {
    const loaded = loadMarkdown("old\n");
    const edited = applyMarkdownUpdate(loaded, "new\n");
    const synced = applyMarkdownUpdate(edited, "from disk\n", ["yworld-sync"]);
    expect(synced.dirty).toBe(false);
    expect(synced.baseline).toBe("from disk\n");
  });

  it("clears dirty only after a successful save", () => {
    const edited = applyMarkdownUpdate(loadMarkdown("a\n"), "b\n");
    expect(markSaved(edited, false).dirty).toBe(true);
    expect(markSaved(edited, false).baseline).toBe("a\n");
    const saved = markSaved(edited, true);
    expect(saved.dirty).toBe(false);
    expect(isMarkdownDirty(saved.baseline, saved.markdown)).toBe(false);
  });

  it("keeps two documents independent", () => {
    const first = applyMarkdownUpdate(loadMarkdown("one\n"), "one!\n");
    const second = loadMarkdown("two\n");
    expect(first.dirty).toBe(true);
    expect(second.dirty).toBe(false);
    expect(second.markdown).toBe("two\n");
  });
});
