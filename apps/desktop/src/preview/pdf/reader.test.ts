import { localEngine, resolveDefaultWasmSource } from "@embedpdf/engine";
import { afterEach, expect, it, vi } from "vitest";
import { firstPage } from "./reader";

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
  const raw = vi.fn(async () => ({}));
  const doc = {
    security: { passwordPrompt: { state: "none" } },
    pages: {
      list: async () => ({
        pages: [{ ref: "one", size: { width: 1024, height: 512 } }],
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

it("opens with explicit read scopes and closes after the first raster", async () => {
  const { engine, doc, terminate, raw } = setup();
  const bytes = new ArrayBuffer(5);
  const result = await firstPage(bytes, new AbortController().signal);
  expect(engine.open).toHaveBeenCalledWith(
    { kind: "bytes", bytes },
    { scope: ["doc.open", "doc.render"] },
  );
  expect(result?.pageCount).toBe(2);
  expect(doc.page).toHaveBeenCalledWith("one");
  expect(raw).toHaveBeenCalledWith({
    viewport: { kind: "scale", scale: 2 },
    includeAnnotations: false,
    includeFormFields: false,
  });
  expect(doc.close).toHaveBeenCalledOnce();
  expect(engine.destroy).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it("terminates even when WASM initialization fails before transport attachment", async () => {
  const { engine, terminate } = setup();
  engine.open.mockRejectedValueOnce(new Error("boot"));
  await expect(
    firstPage(new ArrayBuffer(0), new AbortController().signal),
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
    firstPage(new ArrayBuffer(0), controller.signal),
  ).rejects.toThrow();
  expect(localEngine).not.toHaveBeenCalled();
});
