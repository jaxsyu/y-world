import { invoke } from "@tauri-apps/api/core";

export async function previewPdf(
  fileId: string,
  host: HTMLElement,
  signal: AbortSignal,
  status: (text: string) => void,
) {
  if (signal.aborted) return;
  const task = new AbortController();
  const report = (kind: string) =>
    void invoke("preview_signal", { kind }).catch(() => {});
  const timer = setTimeout(() => {
    task.abort();
    status("PDF 加载超时，请重新打开或选择其他应用。");
    report("pdf-timeout");
  }, 20000);
  const cancel = () => {
    clearTimeout(timer);
    task.abort();
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const [{ firstPage }, bytes] = await Promise.all([
      import("./pdf/reader"),
      invoke<ArrayBuffer>("read_file_bytes", { fileId }),
    ]);
    if (task.signal.aborted) return;
    if (!(bytes instanceof ArrayBuffer)) throw new Error("expected binary IPC");
    report("pdf-bytes");
    const result = await firstPage(bytes, task.signal);
    if (task.signal.aborted) return;
    if (!result) {
      status("此 PDF 需要密码，请使用其他应用打开。");
      report("pdf-locked");
      return;
    }
    const { data, width, height, stride } = result.raster;
    if (stride !== width * 4) throw new Error("unexpected page stride");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute("aria-label", "PDF 第 1 页");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.putImageData(
      new ImageData(new Uint8ClampedArray(data), width, height),
      0,
      0,
    );
    host.replaceChildren(canvas);
    signal.addEventListener(
      "abort",
      () => {
        canvas.width = 0;
        canvas.remove();
      },
      { once: true },
    );
    status(`仅预览第 1 页，共 ${result.pageCount} 页 · 不显示批注和表单`);
    report("pdf-rendered");
  } catch (error) {
    if (task.signal.aborted) return;
    status(
      error === "pdf-too-large"
        ? "此 PDF 超过 64 MiB，请进入批注或使用其他应用打开。"
        : "无法预览此 PDF，请重新打开或选择其他应用。",
    );
    report("pdf-error");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
