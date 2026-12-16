import { localEngine, resolveDefaultWasmSource } from "@embedpdf/engine";
import workerUrl from "@embedpdf/engine/workers/embedpdf-worker.js?url";

// The document handle never crosses this boundary. No viewer, action
// interpreter, editor plugins or IPC in the standalone PDF build.
export async function firstPage(bytes: ArrayBuffer, signal: AbortSignal) {
  const wasm = await resolveDefaultWasmSource({});
  signal.throwIfAborted();
  const worker = new Worker(workerUrl, { type: "module" });
  // If boot fails before the transport attaches, destroy() alone does
  // not terminate a caller-supplied Worker.
  try {
    const engine = localEngine({ ...wasm, worker, encoderWorker: false });
    const stop = () => {
      worker.terminate();
      void engine.destroy().catch(() => {});
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      const doc = await engine.open(
        { kind: "bytes", bytes },
        { scope: ["doc.open", "doc.render"] },
      );
      try {
        if (doc.security.passwordPrompt.state === "required") return null;
        const { pages, pageCount } = await doc.pages.list();
        const first = pages[0];
        if (!first) throw new Error("empty PDF");
        const { width, height } = first.size;
        const longest = Math.max(width, height);
        if (!(Math.min(width, height) > 0 && Number.isFinite(longest)))
          throw new Error("invalid page size");
        // Cap the longer edge, including landscape and unusually tall crops.
        const raster = await doc.page(first.ref).render.raw({
          viewport: { kind: "scale", scale: 2048 / longest },
          includeAnnotations: false,
          includeFormFields: false,
        });
        return { raster, pageCount };
      } finally {
        if (!signal.aborted) await doc.close();
      }
    } finally {
      signal.removeEventListener("abort", stop);
      await engine.destroy();
    }
  } finally {
    worker.terminate();
  }
}
