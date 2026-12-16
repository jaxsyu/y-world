import { localEngine, resolveDefaultWasmSource } from "@embedpdf/engine";
import workerUrl from "@embedpdf/engine/workers/embedpdf-worker.js?url";

// The caller gets only page geometry and rasterization. No document handle,
// action interpreter, editor plugins or IPC in this independent build.
export async function openReader(bytes: ArrayBuffer, signal: AbortSignal) {
  const wasm = await resolveDefaultWasmSource({});
  signal.throwIfAborted();
  const worker = new Worker(workerUrl, { type: "module" });
  let engine: ReturnType<typeof localEngine>;
  try {
    engine = localEngine({ ...wasm, worker, encoderWorker: false });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  let close: (() => Promise<void>) | undefined;
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener("abort", stop);
    // Boot or a document operation may never settle. A caller-owned Worker
    // must also be terminated when the engine has no attached transport.
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      deadline = setTimeout(resolve, 250);
    });
    try {
      try {
        if (close) await Promise.race([close(), limit]);
      } finally {
        await Promise.race([engine.destroy(), limit]);
      }
    } finally {
      clearTimeout(deadline);
      worker.terminate();
    }
  };
  const stop = () => void dispose().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    const doc = await engine.open(
      { kind: "bytes", bytes },
      { scope: ["doc.open", "doc.render"] },
    );
    signal.throwIfAborted();
    close = () => doc.close();
    if (doc.security.passwordPrompt.state === "required") {
      await dispose();
      return null;
    }
    const { pages } = await doc.pages.list();
    signal.throwIfAborted();
    if (!pages.length) throw new Error("empty PDF");
    const ratios = pages.map(({ size, rotation }) => {
      const { width, height } = size;
      const ratio =
        rotation === 90 || rotation === 270 ? width / height : height / width;
      if (!(width > 0 && height > 0 && ratio > 0 && ratio <= 3072))
        throw new Error("invalid page size");
      return ratio;
    });
    return {
      ratios,
      async render(index: number, width: number, job: AbortSignal) {
        signal.throwIfAborted();
        job.throwIfAborted();
        const page = pages[index];
        const raster = await doc
          .page(page.ref)
          .render.raw({
            viewport: { kind: "width", width },
            rotation: page.rotation,
            includeAnnotations: false,
            includeFormFields: false,
          })
          .abortWith(job);
        if (raster.stride !== raster.width * 4)
          throw new Error("unexpected page stride");
        return new ImageData(
          new Uint8ClampedArray(raster.data),
          raster.width,
          raster.height,
        );
      },
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
