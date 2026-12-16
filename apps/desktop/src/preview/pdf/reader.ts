import {
  EngineError,
  EngineErrorCode,
  localEngine,
  resolveDefaultWasmSource,
} from "@embedpdf/engine";
import workerUrl from "@embedpdf/engine/workers/embedpdf-worker.js?url";

type Box = { x: number; y: number; width: number; height: number };

// Engine positions are in unrotated page points. Keep overlays in fractions
// of the displayed paper so zoom and device scale do not change their shape.
export function coordinates(
  size: { width: number; height: number },
  turn: number,
) {
  const { width: w, height: h } = size;
  return {
    point(x: number, y: number) {
      switch (turn) {
        case 90:
          return { x: y * w, y: (1 - x) * h };
        case 180:
          return { x: (1 - x) * w, y: (1 - y) * h };
        case 270:
          return { x: (1 - y) * w, y: x * h };
        default:
          return { x: x * w, y: y * h };
      }
    },
    box({ rect }: { rect: Box }) {
      const x = rect.x / w,
        y = rect.y / h,
        width = rect.width / w,
        height = rect.height / h;
      switch (turn) {
        case 90:
          return { x: 1 - y - height, y: x, width: height, height: width };
        case 180:
          return { x: 1 - x - width, y: 1 - y - height, width, height };
        case 270:
          return { x: y, y: 1 - x - width, width: height, height: width };
        default:
          return { x, y, width, height };
      }
    },
  };
}

// Expose only read operations to the caller. No document handle,
// action interpreter, editor plugins or IPC in this independent build.
export async function openReader(
  bytes: ArrayBuffer,
  signal: AbortSignal,
  password?: (incorrect: boolean) => Promise<string | null>,
) {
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
      {
        scope: [
          "doc.open",
          "doc.render",
          "doc.text.select",
          "doc.text.search",
          "doc.text.copy",
          "doc.annotate.read",
          "doc.forms.read", // Field appearances and signatures.list only.
        ],
      },
    );
    signal.throwIfAborted();
    close = () => doc.close();
    while (doc.security.passwordPrompt.state === "required") {
      const value = await password?.(doc.security.passwordPrompt.incorrect);
      signal.throwIfAborted();
      if (value == null) {
        await dispose();
        return null;
      }
      try {
        await doc.security.unlock({ password: value }).abortWith(signal);
      } catch (error) {
        signal.throwIfAborted();
        if (!EngineError.is(error, EngineErrorCode.DocPasswordIncorrect))
          throw error;
      }
      signal.throwIfAborted();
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
    const indices = new Map(pages.map((p, i) => [p.ref.objectNumber, i]));
    const coords = (i: number) => coordinates(pages[i].size, pages[i].rotation);
    // Explicit engine scopes do not automatically intersect with /P.
    // Expanding pdf.permissions would also grant unrelated editing rights.
    const { permissions } = doc.security.state;
    const canCopy =
      permissions.known &&
      permissions.flags?.copy === true &&
      doc.security.allows("doc.text.copy");
    // A populated signature field is not proof of authenticity. Do not
    // export signer metadata, revision bytes or empty signature fields.
    let signature: "present" | "none" | "unknown" = "unknown";
    try {
      const snapshot = await doc.signatures.list().abortWith(signal);
      if (snapshot.signatures.some((entry) => entry.signed))
        signature = "present";
      else if (snapshot.chainValid) signature = "none";
    } catch {
      // A failed signature read must not prevent read-only viewing.
    }
    signal.throwIfAborted();
    return {
      signature,
      ratios,
      canCopy,
      async notes(index: number, job: AbortSignal) {
        signal.throwIfAborted();
        job.throwIfAborted();
        const { annotations } = await doc
          .page(pages[index].ref)
          .annotations.list()
          .abortWith(job);
        job.throwIfAborted();
        const notes: { box: Box; text: string }[] = [];
        for (const note of annotations) {
          // Only expose plain text from visible, standalone sticky notes.
          if (
            note.subtype !== "text" ||
            note.reply ||
            note.hidden ||
            note.invisible ||
            note.noView ||
            note.opacity === 0
          )
            continue;
          const box = coords(index).box(note);
          const { x, y, width, height } = box;
          if (
            ![x, y, width, height].every(Number.isFinite) ||
            width <= 0 ||
            height <= 0 ||
            x >= 1 ||
            y >= 1 ||
            x + width <= 0 ||
            y + height <= 0
          )
            continue;
          notes.push({ box, text: note.contents ?? "" });
        }
        return notes;
      },
      async geometry(index: number, job: AbortSignal) {
        signal.throwIfAborted();
        job.throwIfAborted();
        const layout = await doc
          .page(pages[index].ref)
          .text.layout()
          .abortWith(job);
        const { point, box } = coords(index);
        return {
          length: layout.charCount,
          hit: (x: number, y: number) => layout.charAt(point(x, y)),
          word: (at: number) => layout.wordAt(at),
          boxes: (start: number, count: number) =>
            layout.segments({ start, count }).map(box),
        };
      },
      async copy(
        index: number,
        range: { start: number; count: number } | undefined,
        job: AbortSignal,
      ) {
        signal.throwIfAborted();
        job.throwIfAborted();
        if (!canCopy) throw new Error("copy unavailable");
        const text = doc.page(pages[index].ref).text;
        return range
          ? text.slice(range).abortWith(job)
          : (await text.get().abortWith(job)).text;
      },
      async search(text: string, cursor: string | undefined, job: AbortSignal) {
        signal.throwIfAborted();
        job.throwIfAborted();
        const { matches, nextCursor } = await doc.search
          .query({ text, cursor, limit: { pages: 12, matches: 100 } })
          .abortWith(job);
        const hits = matches.map((match) => {
          const index = indices.get(match.page.objectNumber);
          if (index === undefined) throw new Error("unknown page");
          return { index, boxes: match.segments.map(coords(index).box) };
        });
        return { hits, nextCursor };
      },
      async render(index: number, width: number, job: AbortSignal) {
        signal.throwIfAborted();
        job.throwIfAborted();
        const page = pages[index];
        const raster = await doc
          .page(page.ref)
          .render.raw({
            viewport: { kind: "width", width },
            rotation: page.rotation,
            // Paint both layers into the same bitmap, respecting screen
            // visibility without mounting interactive widgets or actions.
            usage: "display",
            includeAnnotations: true,
            includeFormFields: true,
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

export type Reader = NonNullable<Awaited<ReturnType<typeof openReader>>>;
export type Geometry = Awaited<ReturnType<Reader["geometry"]>>;
export type Hit = Awaited<ReturnType<Reader["search"]>>["hits"][number];
