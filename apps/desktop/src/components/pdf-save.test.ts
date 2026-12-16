import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "@/app/store";
import {
  notifyEdit,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";
import { createPdfSave } from "./pdf-save";

vi.mock("@/services/file-service", () => ({
  notifyEdit: vi.fn(),
  saveFileBytes: vi.fn(),
  writeRecoverySnapshot: vi.fn(),
}));

const state = useAppStore.getState;
const notify = vi.mocked(notifyEdit);
const write = vi.mocked(saveFileBytes);
const snapshot = vi.mocked(writeRecoverySnapshot);
const success = { ok: true, stillDirty: false };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(fileId = "pdf") {
  state().addOpened([
    {
      fileId,
      format: "pdf",
      displayName: fileId,
      sizeBytes: 2,
      fingerprint: { sizeBytes: 2, sha256: "" },
    },
  ]);
  const pdf = createPdfSave(fileId, Uint8Array.of(0, 1));
  const download = vi.fn(async () => Uint8Array.of(1, 2, 3));
  const finishText = vi.fn(async () => {});
  const detach = pdf.connect({ download, finishText });
  const tab = () => state().tabs.find((tab) => tab.fileId === fileId);
  return { pdf, tab, detach, download, finishText };
}

beforeEach(() => {
  vi.useFakeTimers();
  let gen = 0;
  notify.mockImplementation(async () => ++gen);
  write.mockResolvedValue(success);
  snapshot.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  for (const { fileId } of state().tabs) state().closeTab(fileId);
});

it("never serializes a clean PDF and flushes queued text before saving", async () => {
  const { pdf, tab, download, finishText } = setup();
  expect(await pdf.save()).toBe(true);
  expect(download).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  finishText.mockImplementationOnce(async () => pdf.edited());
  expect(await pdf.save()).toBe(true);
  expect(write).toHaveBeenCalledExactlyOnceWith(
    "pdf",
    Uint8Array.of(1, 2, 3),
    1,
  );
  expect(tab()).toMatchObject({ dirty: false, status: "clean" });
});

it("keeps the correct inactive tab dirty across snapshots and copy exports", async () => {
  const { pdf, tab, download } = setup();
  const other = setup("second");
  pdf.edited();
  expect(tab()).toMatchObject({ dirty: true, status: "dirty" });
  await vi.advanceTimersByTimeAsync(1500);
  pdf.edited();
  await vi.advanceTimersByTimeAsync(1999);
  expect(snapshot).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(snapshot).toHaveBeenCalledExactlyOnceWith(
    "pdf",
    Uint8Array.of(1, 2, 3),
    2,
  );
  download.mockResolvedValue(Uint8Array.of(5));
  expect(await pdf.bytes()).toEqual(Uint8Array.of(5));
  expect(tab()?.dirty).toBe(true);
  expect(other.tab()?.dirty).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect(await pdf.save()).toBe(true);
  expect(write).toHaveBeenCalledExactlyOnceWith("pdf", Uint8Array.of(5), 2);
});

it("waits for the latest generation and ignores late replies for older edits", async () => {
  const { pdf } = setup();
  const first = deferred<number>();
  const second = deferred<number>();
  notify.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  pdf.edited();
  pdf.edited();
  const saving = pdf.save();
  await vi.advanceTimersByTimeAsync(1);
  expect(write).not.toHaveBeenCalled();
  second.resolve(7);
  expect(await saving).toBe(true);
  first.resolve(6);
  await vi.advanceTimersByTimeAsync(2500);
  expect(state().editGenerations.pdf).toBe(7);
  expect(write).toHaveBeenCalledExactlyOnceWith(
    "pdf",
    Uint8Array.of(1, 2, 3),
    7,
  );
  expect(snapshot).not.toHaveBeenCalled();
});

it.each(["export", "write"])(
  "coalesces saves and preserves a newer edit during %s",
  async (stage) => {
    const { pdf, tab, download } = setup();
    const gate = deferred<void>();
    if (stage === "export")
      download.mockImplementationOnce(async () => {
        await gate.promise;
        return Uint8Array.of(9);
      });
    else
      write.mockImplementationOnce(async () => {
        await gate.promise;
        return success;
      });
    pdf.edited();
    const saving = pdf.save();
    expect(pdf.save()).toBe(saving);
    await vi.advanceTimersByTimeAsync(5);
    expect(tab()?.status).toBe("saving");
    pdf.edited();
    gate.resolve();
    expect(await saving).toBe(false);
    expect(write).toHaveBeenCalledTimes(stage === "export" ? 0 : 1);
    expect(tab()).toMatchObject({ dirty: true, status: "dirty" });
    expect(await pdf.save()).toBe(true);
    expect(write).toHaveBeenLastCalledWith("pdf", Uint8Array.of(1, 2, 3), 2);
  },
);

it.each(["notify", "export", "ipc", "conflict", "io", "stillDirty"])(
  "preserves unsaved changes and allows retry after %s",
  async (failure) => {
    const { pdf, tab, download } = setup();
    if (failure === "notify")
      notify.mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
    if (failure === "export") download.mockRejectedValueOnce(Error());
    if (failure === "ipc") write.mockRejectedValueOnce(Error());
    if (failure === "conflict" || failure === "io")
      write.mockResolvedValueOnce({
        ok: false,
        error: failure,
        stillDirty: true,
      });
    if (failure === "stillDirty")
      write.mockResolvedValueOnce({ ok: true, stillDirty: true });
    pdf.edited();
    expect(await pdf.save()).toBe(false);
    expect(tab()).toMatchObject({
      dirty: true,
      status:
        failure === "conflict"
          ? "conflict"
          : failure === "stillDirty"
            ? "dirty"
            : "error",
    });
    if (failure === "notify" || failure === "export")
      expect(write).not.toHaveBeenCalled();
    expect(await pdf.save()).toBe(true);
    expect(tab()?.dirty).toBe(false);
  },
);

it("drops stale snapshots, save-as exports and writes after disposal", async () => {
  const { pdf, detach, download } = setup();
  const gate = deferred<Uint8Array<ArrayBuffer>>();
  download.mockReturnValue(gate.promise);
  pdf.edited();
  await vi.advanceTimersByTimeAsync(2000);
  const copy = pdf.bytes();
  const saving = pdf.save();
  await vi.advanceTimersByTimeAsync(1);
  expect(download).toHaveBeenCalledTimes(3);
  detach();
  state().closeTab("pdf");
  const fresh = setup();
  gate.resolve(Uint8Array.of(0));
  expect(await copy).toBeNull();
  expect(await saving).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(fresh.tab()?.status).toBe("clean");
});

it("requires a new generation before retrying a rejected version", async () => {
  const { pdf, tab } = setup();
  pdf.edited();
  write.mockResolvedValueOnce({
    ok: false,
    error: "editGenerationMismatch",
    stillDirty: true,
  });
  expect(await pdf.save()).toBe(false);
  expect(tab()?.dirty).toBe(true);
  expect(write).toHaveBeenCalledTimes(1);
  expect(await pdf.save()).toBe(true);
  expect(write).toHaveBeenLastCalledWith("pdf", Uint8Array.of(1, 2, 3), 2);
});

it("keeps the live revision when a background export fails", async () => {
  const { pdf, tab, download } = setup();
  download.mockRejectedValueOnce(Error());
  pdf.edited();
  await vi.advanceTimersByTimeAsync(2100);
  expect(snapshot).not.toHaveBeenCalled();
  expect(tab()).toMatchObject({ dirty: true, status: "dirty" });
  expect(await pdf.save()).toBe(true);
});

it("returns to the open revision without exporting or writing", async () => {
  const { pdf, tab, download } = setup();
  pdf.edited("draw");
  pdf.edited("undo", "draw");
  expect(tab()).toMatchObject({ dirty: false, status: "clean" });
  expect(await pdf.save()).toBe(true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(download).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  pdf.edited("redo", "undo");
  expect(tab()?.dirty).toBe(true);
});

it("recognizes the last save in either direction without confusing branches", async () => {
  const { pdf, tab } = setup();
  pdf.edited("a");
  await pdf.save();
  pdf.edited("b");
  pdf.edited("c");
  pdf.edited("undo-c", "c");
  expect(tab()?.status).toBe("dirty");
  pdf.edited("undo-b", "b");
  expect(tab()?.status).toBe("clean");
  pdf.edited("undo-a", "a");
  expect(tab()?.status).toBe("dirty");
  pdf.edited("redo-a", "undo-a");
  expect(tab()?.status).toBe("clean");
  pdf.edited("undo-again", "redo-a");
  pdf.edited("different");
  expect(tab()?.status).toBe("dirty");
  pdf.edited("back", "different");
  expect(tab()?.status).toBe("dirty");
  pdf.edited("other", "unknown");
  expect(tab()?.status).toBe("dirty");
});

it.each([true, false])(
  "clears recovery with the exact baseline, previous save %s",
  async (saved) => {
    const { pdf, download, tab } = setup();
    if (saved) {
      pdf.edited("a");
      await pdf.save();
    }
    download.mockResolvedValue(Uint8Array.of(5));
    pdf.edited("b");
    await vi.advanceTimersByTimeAsync(2100);
    expect(snapshot).toHaveBeenCalledTimes(1);
    pdf.edited("undo", "b");
    await vi.advanceTimersByTimeAsync(2100);
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(snapshot).toHaveBeenLastCalledWith(
      "pdf",
      saved ? Uint8Array.of(1, 2, 3) : Uint8Array.of(0, 1),
      saved ? 3 : 2,
    );
    expect(tab()?.status).toBe("clean");
    expect(write).toHaveBeenCalledTimes(saved ? 1 : 0);
  },
);

it("keeps the last acknowledged revision after a failed save", async () => {
  const { pdf, tab } = setup();
  pdf.edited("a");
  await pdf.save();
  pdf.edited("b");
  write.mockResolvedValueOnce({
    ok: false,
    stillDirty: true,
    error: "conflict",
  });
  expect(await pdf.save()).toBe(false);
  expect(tab()?.status).toBe("conflict");
  pdf.edited("undo-b", "b");
  expect(tab()?.status).toBe("clean");
  pdf.edited("redo-b", "undo-b");
  expect(tab()?.status).toBe("dirty");
});

it.each([true, false])(
  "reconciles an undo while writing, save succeeded %s",
  async (ok) => {
    const { pdf, tab } = setup();
    const gate = deferred<void>();
    write.mockImplementationOnce(async () => {
      await gate.promise;
      return ok
        ? success
        : { ok: false, stillDirty: true, error: "editGenerationMismatch" };
    });
    pdf.edited("a");
    const saving = pdf.save();
    await vi.advanceTimersByTimeAsync(1);
    pdf.edited("undo", "a");
    expect(tab()).toMatchObject({ dirty: true, status: "saving" });
    gate.resolve();
    await saving;
    expect(tab()?.status).toBe(ok ? "dirty" : "clean");
    pdf.edited("redo", "undo");
    expect(tab()?.status).toBe(ok ? "clean" : "dirty");
  },
);

it("does not write a stale export if undo returns to the save point", async () => {
  const { pdf, tab, download } = setup();
  const gate = deferred<Uint8Array<ArrayBuffer>>();
  download.mockReturnValueOnce(gate.promise);
  pdf.edited("a");
  const saving = pdf.save();
  await vi.advanceTimersByTimeAsync(1);
  pdf.edited("undo", "a");
  gate.resolve(Uint8Array.of(4));
  await saving;
  expect(write).not.toHaveBeenCalled();
  expect(tab()).toMatchObject({ dirty: false, status: "clean" });
});
