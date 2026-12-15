// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorHandoff, focusEditor } from "./editor-handoff";
import { useAppStore } from "./store";
import { EngineHost } from "@/components/EngineHost";
import type { OpenedFileDto } from "@/core/format";
import * as files from "@/services/file-service";

let rejectCrepe = false;
vi.mock(import("@milkdown/crepe"), async (original) => {
  const real = await original();
  return {
    ...real,
    Crepe: class extends real.Crepe {
      constructor(...args: ConstructorParameters<typeof real.Crepe>) {
        super(...args);
        if (rejectCrepe) {
          this.create = async () => {
            throw new Error("initialization failed");
          };
        }
      }
    },
  };
});

vi.mock("@/services/file-service", () => ({
  getFileMeta: vi.fn(),
  takeEditorHandoff: vi.fn(),
  editorHandoffFailed: vi.fn(),
  editorPainted: vi.fn(),
  readFileBytes: vi.fn(),
}));
vi.mock("@/perf", () => ({ perfMark: vi.fn() }));

let pdfResult: ((ok: boolean) => void) | undefined;
vi.mock("@/features/pdf/pdf-engine", () => ({
  PdfSpike({ onLoadResult }: { onLoadResult: typeof pdfResult }) {
    pdfResult = onLoadResult;
    return null;
  },
}));

const meta = (fileId: string): OpenedFileDto => ({
  fileId,
  format: fileId.endsWith("pdf") ? "pdf" : "markdown",
  displayName: fileId,
  sizeBytes: 3,
  fingerprint: { sizeBytes: 3, sha256: "" },
});
const state = useAppStore.getState;
let handoff: EditorHandoff;
let root: Root;
let unsubscribe: () => void;
const take = vi.mocked(files.takeEditorHandoff);
const read = vi.mocked(files.readFileBytes);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  pdfResult = undefined;
  take.mockResolvedValue(null);
  vi.mocked(files.getFileMeta).mockImplementation(async (id) => meta(id));
  vi.mocked(files.editorPainted).mockResolvedValue(undefined);
  vi.mocked(files.editorHandoffFailed).mockResolvedValue(undefined);
  read.mockResolvedValue(new TextEncoder().encode("# A"));
  handoff = new EditorHandoff(vi.fn());
  unsubscribe = useAppStore.subscribe(handoff.checkActive);
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  unsubscribe();
  await act(async () => root.unmount());
  for (const { fileId } of state().tabs) state().closeTab(fileId);
  vi.unstubAllGlobals();
});

async function mount(id: string) {
  take.mockResolvedValueOnce(id);
  await handoff.wake();
  expect(files.editorPainted).not.toHaveBeenCalled();
  const file = state().files.find((f) => f.fileId === id)!;
  await act(async () => {
    root.render(
      <EngineHost
        file={file}
        locale="zh-CN"
        findQuery=""
        resolvedTheme="light"
        onLoadResult={(ok) => void handoff.report(id, ok)}
      />,
    );
  });
}

it("waits for the actual Markdown read and Crepe startup", async () => {
  let resolve!: (data: Uint8Array) => void;
  read.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  await mount("a");
  expect(files.editorPainted).not.toHaveBeenCalled();
  await act(async () => resolve(new TextEncoder().encode("# 标题")));
  await vi.waitFor(() => expect(files.editorPainted).toHaveBeenCalledWith("a"));
  expect(state().activeFileId).toBe("a");
  expect(files.editorHandoffFailed).not.toHaveBeenCalled();
});

it.each(["read", "encoding"])(
  "rejects %s errors and removes only the temporary tab",
  async (error) => {
    state().addOpened([meta("existing")]);
    state().setTabDirty("existing", true);
    if (error === "read") read.mockRejectedValueOnce(new Error("missing"));
    else read.mockResolvedValueOnce(new Uint8Array([0xff]));
    await mount("bad");
    expect(files.editorPainted).not.toHaveBeenCalled();
    expect(files.editorHandoffFailed).toHaveBeenCalledWith("bad");
    expect(state().tabs).toMatchObject([{ fileId: "existing", dirty: true }]);
  },
);

it.each([true, false])(
  "waits for the PDF engine to report ready=%s",
  async (ok) => {
    await mount("test.pdf");
    expect(files.editorPainted).not.toHaveBeenCalled();
    expect(pdfResult).toBeDefined();
    await act(async () => pdfResult!(ok));
    expect(files.editorPainted).toHaveBeenCalledTimes(ok ? 1 : 0);
    expect(files.editorHandoffFailed).toHaveBeenCalledTimes(ok ? 0 : 1);
  },
);

it("ignores duplicate wakeups and stale load results after timeout and retry", async () => {
  take.mockResolvedValueOnce("old").mockResolvedValueOnce("new");
  await Promise.all([handoff.wake(), handoff.wake()]);
  expect(take).toHaveBeenCalledTimes(1);
  handoff.cancel("old");
  await vi.waitFor(() => expect(state().activeFileId).toBe("new"));
  await handoff.report("old", true);
  handoff.cancel("old");
  await Promise.all([handoff.report("new", true), handoff.report("new", true)]);
  expect(files.editorPainted).toHaveBeenCalledExactlyOnceWith("new");
  expect(state().tabs).toMatchObject([{ fileId: "new" }]);
});

it("rejects late ready after a tab switch or close", async () => {
  state().addOpened([meta("existing")]);
  take.mockResolvedValueOnce("a").mockResolvedValueOnce("b");
  await handoff.wake();
  state().setActive("existing");
  await vi.waitFor(() => expect(state().activeFileId).toBe("b"));
  state().closeTab("b");
  await handoff.report("b", true);
  expect(files.editorHandoffFailed).toHaveBeenCalledTimes(2);
  expect(files.editorPainted).not.toHaveBeenCalled();
  expect(state().activeFileId).toBe("existing");
});

it("focuses existing dirty content without reloading or acknowledging a transfer", async () => {
  state().addOpened([meta("a"), meta("b")]);
  state().setTabDirty("a", true);
  await focusEditor("a");
  expect(state().activeFileId).toBe("a");
  expect(state().tabs).toHaveLength(2);
  expect(state().tabs[0].dirty).toBe(true);
  expect(files.getFileMeta).not.toHaveBeenCalled();
  expect(files.editorPainted).not.toHaveBeenCalled();
});

it("keeps the preview when Crepe rejects initialization", async () => {
  rejectCrepe = true;
  try {
    await mount("broken");
    expect(files.editorPainted).not.toHaveBeenCalled();
    expect(files.editorHandoffFailed).toHaveBeenCalledWith("broken");
    expect(state().tabs).toHaveLength(0);
  } finally {
    rejectCrepe = false;
  }
});

it("rejects unavailable metadata without creating a tab", async () => {
  take.mockResolvedValueOnce("expired");
  vi.mocked(files.getFileMeta).mockRejectedValueOnce(new Error("expired"));
  await handoff.wake();
  expect(files.editorHandoffFailed).toHaveBeenCalledWith("expired");
  expect(files.editorPainted).not.toHaveBeenCalled();
  expect(state().tabs).toHaveLength(0);
});

it("discards a late confirmation if Rust already cancelled the provisional tab", async () => {
  let resolve!: () => void;
  take.mockResolvedValueOnce("slow").mockResolvedValueOnce("retry");
  vi.mocked(files.editorPainted).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await handoff.wake();
  const pending = handoff.report("slow", true);
  handoff.cancel("slow");
  await vi.waitFor(() => expect(state().activeFileId).toBe("retry"));
  resolve();
  await pending;
  expect(state().tabs).toMatchObject([{ fileId: "retry" }]);
  await handoff.report("retry", true);
  expect(files.editorPainted).toHaveBeenLastCalledWith("retry");
});
