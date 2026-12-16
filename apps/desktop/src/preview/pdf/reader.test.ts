import { localEngine, resolveDefaultWasmSource } from "@embedpdf/engine";
import { afterEach, expect, it, vi } from "vitest";
import { openReader, coordinates } from "./reader";

vi.mock("@embedpdf/engine", () => ({
  resolveDefaultWasmSource: vi.fn(async () => ({ wasmUrl: "/local.wasm" })),
  localEngine: vi.fn(),
  EngineErrorCode: { DocPasswordIncorrect: "DocPasswordIncorrect" },
  EngineError: { is: (value: unknown, code: string) => value === code },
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
  const list = vi.fn();
  const doc = {
    signatures: {
      list: vi.fn(() => ({
        abortWith: async () => ({
          chainValid: true,
          signatures: [] as { signed: boolean }[],
        }),
      })),
    },
    security: {
      state: { permissions: { known: true, flags: { copy: true } } },
      allows: () => true,
      passwordPrompt: { state: "none", incorrect: false },
      unlock: vi.fn(),
    },
    pages: {
      list: async () => ({
        pages: [
          { ref: "one", rotation: 90, size: { width: 1024, height: 512 } },
        ],
        pageCount: 2,
      }),
    },
    page: vi.fn(() => ({ render: { raw }, annotations: { list } })),
    close: vi.fn(),
  };
  const engine = {
    open: vi.fn(async () => doc),
    destroy: vi.fn(async () => {}),
  };
  vi.mocked(localEngine).mockReturnValue(
    engine as unknown as ReturnType<typeof localEngine>,
  );
  return { engine, doc, terminate, raw, list };
}

it("opens with read scopes and retains the worker until navigation", async () => {
  const { engine, doc, terminate, raw } = setup();
  const bytes = new ArrayBuffer(5);
  const controller = new AbortController();
  const result = await openReader(bytes, controller.signal);
  expect(engine.open).toHaveBeenCalledWith(
    { kind: "bytes", bytes },
    {
      scope: [
        "doc.open",
        "doc.render",
        "doc.text.select",
        "doc.text.search",
        "doc.text.copy",
        "doc.annotate.read",
        "doc.forms.read",
      ],
    },
  );
  expect(result?.ratios).toEqual([2]);
  expect(raw).not.toHaveBeenCalled();
  expect(doc.close).not.toHaveBeenCalled();
  controller.abort();
  await vi.waitFor(() => expect(terminate).toHaveBeenCalledOnce());
  expect(doc.close).toHaveBeenCalledOnce();
  expect(engine.destroy).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it.each([800, 106])(
  "paints visible annotations and fields in a single %i px raster",
  async (width) => {
    const { doc, raw } = setup();
    const controller = new AbortController();
    const reader = await openReader(new ArrayBuffer(5), controller.signal);
    await reader?.render(0, width, controller.signal);
    expect(doc.page).toHaveBeenCalledWith("one");
    expect(raw).toHaveBeenCalledExactlyOnceWith({
      viewport: { kind: "width", width },
      rotation: 90,
      usage: "display",
      includeAnnotations: true,
      includeFormFields: true,
    });
    controller.abort();
  },
);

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

it.each([0, 90, 180, 270])(
  "maps rendered selection boxes back to the same glyph at %i°",
  (turn) => {
    const { point, box } = coordinates({ width: 600, height: 720 }, turn);
    const b = box({ rect: { x: 36, y: 60, width: 54, height: 18 } });
    const p = point(b.x + b.width / 2, b.y + b.height / 2);
    expect(p.x).toBeCloseTo(63);
    expect(p.y).toBeCloseTo(69);
    expect(b.width).toBeCloseTo(turn % 180 ? 18 / 720 : 54 / 600);
  },
);

it.each(["unknown", "restricted", "engine-denied"])(
  "does not extract text when copy access is %s",
  async (reason) => {
    const { doc } = setup();
    doc.security.state.permissions = {
      known: reason !== "unknown",
      flags: { copy: reason !== "restricted" },
    };
    doc.security.allows = () => reason !== "engine-denied";
    const controller = new AbortController();
    const reader = await openReader(new ArrayBuffer(2), controller.signal);
    expect(reader?.canCopy).toBe(false);
    await expect(reader?.copy(0, undefined, controller.signal)).rejects.toThrow(
      "copy unavailable",
    );
    expect(doc.page).not.toHaveBeenCalled();
    controller.abort();
  },
);

it("retries a wrong password on the same worker before reading pages or signatures", async () => {
  const { doc, engine, terminate } = setup();
  const controller = new AbortController();
  const prompt = doc.security.passwordPrompt;
  prompt.state = "required";
  const ask = vi.fn(async (incorrect: boolean) => {
    expect(doc.signatures.list).not.toHaveBeenCalled();
    return incorrect ? " correct " : "wrong";
  });
  doc.security.unlock
    .mockImplementationOnce(() => ({
      abortWith: async () => {
        prompt.incorrect = true;
        throw "DocPasswordIncorrect";
      },
    }))
    .mockImplementationOnce(() => ({
      abortWith: async () => {
        prompt.state = "none";
      },
    }));
  const reader = await openReader(new ArrayBuffer(1), controller.signal, ask);
  expect(reader?.ratios).toEqual([2]);
  expect(ask.mock.calls).toEqual([[false], [true]]);
  expect(doc.security.unlock).toHaveBeenLastCalledWith({
    password: " correct ",
  });
  expect(engine.open).toHaveBeenCalledOnce();
  expect(doc.signatures.list).toHaveBeenCalledOnce();
  controller.abort();
  await vi.waitFor(() => expect(terminate).toHaveBeenCalledOnce());
});

it("does not treat other engine errors as an invitation to retry the password", async () => {
  const { doc, terminate } = setup();
  doc.security.passwordPrompt = { state: "required", incorrect: true };
  doc.security.unlock.mockReturnValue({
    abortWith: async () => {
      throw new Error("unavailable");
    },
  });
  const ask = vi.fn(async () => "sample");
  await expect(
    openReader(new ArrayBuffer(1), new AbortController().signal, ask),
  ).rejects.toThrow("unavailable");
  expect(ask).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it.each(["cancel", "navigate"])(
  "closes the locked worker on %s without attempting unlock",
  async (mode) => {
    const { doc, terminate } = setup();
    const controller = new AbortController();
    doc.security.passwordPrompt.state = "required";
    const opening = openReader(
      new ArrayBuffer(1),
      controller.signal,
      async () => {
        if (mode === "navigate") controller.abort();
        return null;
      },
    );
    if (mode === "navigate") await expect(opening).rejects.toThrow();
    else expect(await opening).toBeNull();
    await vi.waitFor(() => expect(terminate).toHaveBeenCalledOnce());
    expect(doc.security.unlock).not.toHaveBeenCalled();
    expect(doc.signatures.list).not.toHaveBeenCalled();
  },
);

it.each([
  ["signed", "present"],
  ["empty", "none"],
  ["invalid-chain", "unknown"],
  ["unavailable", "unknown"],
])("only exposes signature presence for %s", async (mode, expected) => {
  const { doc } = setup();
  const controller = new AbortController();
  doc.signatures.list.mockReturnValue({
    abortWith: async () => {
      if (mode === "unavailable") throw new Error("failed");
      return {
        chainValid: mode !== "invalid-chain",
        signatures: [{ signed: mode === "signed", signer: "private" }],
      };
    },
  });
  const result = await openReader(new ArrayBuffer(1), controller.signal);
  expect(result?.signature).toBe(expected);
  expect(JSON.stringify(result)).not.toContain("private");
  controller.abort();
});

it("exposes only the plain body and rotated box of visible standalone notes", async () => {
  const { list } = setup();
  const note = {
    subtype: "text",
    rect: { x: 128, y: 64, width: 32, height: 32 },
    contents: "示例\n<em>abc</em>",
    author: "omitted",
  };
  const excluded = [
    { subtype: "free-text" },
    { hidden: true },
    { invisible: true },
    { noView: true },
    { opacity: 0 },
    { reply: {} },
    { rect: { ...note.rect, x: NaN } },
    { rect: { ...note.rect, y: -100 } },
  ];
  list.mockReturnValue({
    abortWith: async () => ({
      annotations: [
        note,
        ...excluded.map((change) => ({ ...note, ...change })),
      ],
    }),
  });
  const controller = new AbortController();
  const reader = await openReader(new ArrayBuffer(2), controller.signal);
  expect(list).not.toHaveBeenCalled();
  expect(await reader?.notes(0, controller.signal)).toEqual([
    {
      box: { x: 0.8125, y: 0.125, width: 0.0625, height: 0.03125 },
      text: note.contents,
    },
  ]);
  controller.abort();
});
