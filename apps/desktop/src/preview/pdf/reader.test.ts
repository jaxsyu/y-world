import { localEngine, resolveDefaultWasmSource } from "@embedpdf/engine";
import { afterEach, expect, it, vi } from "vitest";
import { openReader } from "./reader";

vi.mock("@embedpdf/engine", () => ({
  resolveDefaultWasmSource: vi.fn(async () => ({ wasmUrl: "/local.wasm" })),
  localEngine: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup() {
  const terminate = vi.fn();
  vi.stubGlobal(
    "Worker",
    class {
      terminate = terminate;
    },
  );
  const raw = vi.fn(() => ({
    abortWith: async () => ({
      width: 1,
      height: 1,
      stride: 4,
      data: new ArrayBuffer(4),
    }),
  }));
  vi.stubGlobal("ImageData", class {});
  const doc = {
    security: { passwordPrompt: { state: "none" } },
    pages: {
      list: async () => ({
        pages: [
          { ref: "one", rotation: 90, size: { width: 1024, height: 512 } },
        ],
        pageCount: 2,
      }),
    },
    page: vi.fn(() => ({ render: { raw } })),
    close: vi.fn(),
  };
  const engine = {
    open: vi.fn(async () => doc),
    destroy: vi.fn(async () => {}),
  };
  vi.mocked(localEngine).mockReturnValue(
    engine as unknown as ReturnType<typeof localEngine>,
  );
  return { engine, doc, terminate, raw };
}

it("opens with read scopes and retains the worker until navigation", async () => {
  const { engine, doc, terminate, raw } = setup();
  const bytes = new ArrayBuffer(5);
  const controller = new AbortController();
  const result = await openReader(bytes, controller.signal);
  expect(engine.open).toHaveBeenCalledWith(
    { kind: "bytes", bytes },
    { scope: ["doc.open", "doc.render"] },
  );
  expect(result?.ratios).toEqual([2]);
  expect(raw).not.toHaveBeenCalled();
  await result?.render(0, 800, controller.signal);
  expect(doc.page).toHaveBeenCalledWith("one");
  expect(raw).toHaveBeenCalledWith({
    viewport: { kind: "width", width: 800 },
    rotation: 90,
    includeAnnotations: false,
    includeFormFields: false,
  });
  expect(doc.close).not.toHaveBeenCalled();
  controller.abort();
  await vi.waitFor(() => expect(terminate).toHaveBeenCalledOnce());
  expect(doc.close).toHaveBeenCalledOnce();
  expect(engine.destroy).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it("terminates even when WASM initialization fails before transport attachment", async () => {
  const { engine, terminate } = setup();
  engine.open.mockRejectedValueOnce(new Error("boot"));
  await expect(
    openReader(new ArrayBuffer(0), new AbortController().signal),
  ).rejects.toThrow("boot");
  expect(terminate).toHaveBeenCalledOnce();
  expect(engine.destroy).toHaveBeenCalledOnce();
});

it("does not start a Worker after a late WASM resolution", async () => {
  setup();
  const controller = new AbortController();
  vi.mocked(resolveDefaultWasmSource).mockImplementationOnce(async () => {
    controller.abort();
    return {};
  });
  await expect(
    openReader(new ArrayBuffer(0), controller.signal),
  ).rejects.toThrow();
  expect(localEngine).not.toHaveBeenCalled();
});

it("releases a worker even when closing a document stalls", async () => {
  vi.useFakeTimers();
  try {
    const { engine, doc, terminate } = setup();
    doc.close.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    await openReader(new ArrayBuffer(1), controller.signal);
    controller.abort();
    await vi.advanceTimersByTimeAsync(260);
    expect(engine.destroy).toHaveBeenCalledOnce();
    expect(terminate).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
