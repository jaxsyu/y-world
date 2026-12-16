import { invoke } from "@tauri-apps/api/core";
import { mountPages, type PdfControls } from "./pdf-view";
import { allowAnnotation, askPassword, showSecurity } from "./pdf-security";
import "./pdf.css";

export async function previewPdf(
  fileId: string,
  host: HTMLElement,
  signal: AbortSignal,
  status: (text: string) => void,
  controls: (controls?: PdfControls) => void,
) {
  if (signal.aborted) return;
  allowAnnotation(false);
  let protectedFile = false;
  const task = new AbortController();
  const report = (kind: string) =>
    void invoke("preview_signal", { kind }).catch(() => {});
  function timeout() {
    fail("PDF 加载超时。", "pdf-timeout");
  }
  function fail(message: string, kind: string) {
    if (task.signal.aborted) return;
    cancel();
    status(message);
    if (kind !== "pdf-locked") report(kind);
    if (!protectedFile) allowAnnotation(true);
    if (kind === "pdf-too-large") return;
    const retry = document.createElement("button");
    retry.className = "pdf-retry";
    retry.textContent = kind === "pdf-locked" ? "重新输入密码" : "重新加载";
    retry.onclick = () => {
      retry.remove();
      status("正在加载 PDF…");
      void previewPdf(fileId, host, signal, status, controls);
    };
    host.replaceChildren(retry);
  }
  let timer = setTimeout(timeout, 20000);
  async function password(incorrect: boolean) {
    clearTimeout(timer);
    if (!protectedFile) report("pdf-locked");
    protectedFile = true;
    status("");
    const value = await askPassword(host, task.signal, incorrect);
    if (!task.signal.aborted && value !== null) {
      status("正在打开 PDF…");
      timer = setTimeout(timeout, 20000);
    }
    return value;
  }
  function cancel() {
    clearTimeout(timer);
    task.abort();
    controls();
    signal.removeEventListener("abort", cancel);
  }
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const [{ openReader }, bytes] = await Promise.all([
      import("./pdf/reader"),
      invoke<ArrayBuffer>("read_file_bytes", { fileId }),
    ]);
    if (task.signal.aborted) return;
    if (!(bytes instanceof ArrayBuffer)) throw new Error("expected binary IPC");
    report("pdf-bytes");
    const reader = await openReader(bytes, task.signal, password);
    if (task.signal.aborted) return;
    if (!reader) {
      fail("已取消输入密码。", "pdf-locked");
      return;
    }
    clearTimeout(timer);
    status("");
    showSecurity(reader.signature, protectedFile, task.signal);
    allowAnnotation(!protectedFile);
    controls(
      mountPages(
        reader,
        host,
        task.signal,
        () => report("pdf-rendered"),
        timeout,
      ),
    );
  } catch (error) {
    if (error === "pdf-too-large")
      fail(
        "此 PDF 超过 64 MiB，请进入批注或使用其他应用打开。",
        "pdf-too-large",
      );
    else fail("无法预览此 PDF，请重试或选择其他应用。", "pdf-error");
  }
}
