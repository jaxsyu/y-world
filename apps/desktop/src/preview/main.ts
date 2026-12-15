import { invoke } from "@tauri-apps/api/core";

interface PreviewDelivery {
  fileId?: string | null;
  error?: string | null;
  prompt?: boolean;
  assetUrl?: string | null;
}

interface SpikeMode {
  handoff: boolean;
  asset: boolean;
}

interface AssetUrls {
  assetUrl: string;
  customUrl: string;
}

function setStatus(text: string): void {
  const node = document.getElementById("status");
  if (node) {
    node.textContent = text;
  }
}

async function report(kind: string, ok: boolean, code: string): Promise<void> {
  await invoke("spike_report", { kind, ok, code });
}

async function show(reason: "first_frame" | "error"): Promise<void> {
  await invoke("preview_show", { reason });
}

function highlightCode(): string {
  const agent = navigator.userAgent;
  const match = /AppleWebKit\/([\d.]+)/.exec(agent);
  return match ? `webkit-${match[1]}` : "webkit-unknown";
}

async function checkHighlight(): Promise<void> {
  const cssWithHighlights = (
    globalThis as {
      CSS?: {
        highlights?: {
          set: (name: string, value: unknown) => void;
          has: (name: string) => boolean;
        };
      };
    }
  ).CSS;
  const HighlightCtor = (
    globalThis as { Highlight?: new (range: Range) => unknown }
  ).Highlight;
  const apiPresent =
    typeof cssWithHighlights?.highlights !== "undefined" &&
    typeof HighlightCtor === "function";
  let constructed = false;
  if (apiPresent && cssWithHighlights?.highlights && HighlightCtor) {
    try {
      const range = document.createRange();
      range.selectNodeContents(document.body);
      const highlight = new HighlightCtor(range);
      cssWithHighlights.highlights.set("yworld-spike", highlight);
      constructed = cssWithHighlights.highlights.has("yworld-spike");
    } catch {
      constructed = false;
    }
  }
  await report(
    "highlight",
    constructed,
    apiPresent ? highlightCode() : "api-absent",
  );
}

async function checkAcl(): Promise<void> {
  let code = "other";
  try {
    await invoke("save_file_bytes", {
      fileId: "spike-missing",
      bytes: [],
      editGeneration: 0,
    });
    code = "command-ok";
  } catch (error) {
    const message = String(error);
    if (message.includes("not allowed")) {
      code = "acl-denied";
    } else if (message.includes("not found")) {
      code = "command-ran";
    }
  }
  await report("acl", code === "command-ran" || code === "command-ok", code);
}

async function fetchCode(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    return `status-${response.status}`;
  } catch {
    return "fetch-failed";
  }
}

async function checkAssets(): Promise<void> {
  const urls = await invoke<AssetUrls>("spike_asset_urls");
  const globalCode = urls.assetUrl
    ? await fetchCode(urls.assetUrl)
    : "missing-url";
  const customCode = urls.customUrl
    ? await fetchCode(urls.customUrl)
    : "missing-url";
  await report("asset_global", globalCode === "status-200", globalCode);
  await report("asset_custom", customCode === "status-200", customCode);
}

async function readLength(fileId: string): Promise<number> {
  const bytes = await invoke<number[]>("read_file_bytes", { fileId });
  return bytes.length;
}

function reportSignal(kind: string): void {
  void invoke("preview_signal", { kind }).catch(() => {
    /* The spike page does not have this command. */
  });
}

async function productionPreview(): Promise<void> {
  reportSignal("script");
  queueMicrotask(() => reportSignal("microtask"));
  window.setTimeout(() => reportSignal("timer"), 0);
  window.setTimeout(() => reportSignal("timer-50"), 50);
  void document.fonts.ready.then(() => reportSignal("fonts"));
  window.requestAnimationFrame(() => reportSignal("raf"));
  try {
    await invoke("save_file_bytes", {
      fileId: "missing",
      bytes: [],
      editGeneration: 0,
    });
    reportSignal("acl-allowed");
  } catch (error) {
    reportSignal(
      String(error).includes("not allowed") ? "acl-denied" : "acl-other",
    );
  }

  const delivery = await invoke<PreviewDelivery | null>("preview_ready");
  const edit = document.getElementById("edit");
  if (delivery?.error) {
    setStatus(delivery.error);
    if (edit instanceof HTMLButtonElement) {
      edit.hidden = false;
      edit.addEventListener("click", () => {
        void invoke("open_in_editor", { fileId: delivery.fileId ?? null }).catch(
          () => {
            setStatus("暂时无法打开编辑器，预览窗口仍在");
          },
        );
      });
    }
    await invoke("preview_show", { reason: "error" });
    return;
  }
  if (!delivery?.fileId) {
    setStatus("没有文件");
    await invoke("preview_show", { reason: "error" });
    return;
  }
  setStatus("正在打开");
  if (delivery.assetUrl) {
    const loaded = new Image();
    loaded.onload = () => reportSignal("asset-load");
    loaded.onerror = () => reportSignal("asset-error");
    loaded.src = delivery.assetUrl;
    const blocked = new Image();
    blocked.onload = () => reportSignal("asset-bad-load");
    blocked.onerror = () => reportSignal("asset-bad-error");
    blocked.src = "ywasset://localhost/not-a-real-token";
  }
  window.setTimeout(() => {
    void invoke("preview_show", { reason: "signal" });
  }, 0);
}

async function main(): Promise<void> {
  await checkHighlight();
  await checkAcl();
  const mode = await invoke<SpikeMode>("spike_mode");
  if (mode.asset) {
    await checkAssets();
    setStatus("资源检查已完成");
    await show("first_frame");
    return;
  }
  const delivery = await invoke<PreviewDelivery | null>("preview_ready");
  if (!delivery) {
    setStatus("没有文件");
    await show("error");
    return;
  }
  if (delivery.error) {
    setStatus(delivery.error);
    await show("error");
    return;
  }
  if (!delivery.fileId) {
    setStatus("没有文件");
    await show("error");
    return;
  }
  try {
    const length = await readLength(delivery.fileId);
    setStatus(`已读取 ${length} 字节`);
    await show("first_frame");
  } catch {
    setStatus("读取失败");
    await show("error");
    return;
  }
  if (mode.handoff) {
    try {
      await invoke("open_in_editor", { fileId: delivery.fileId });
      setStatus("已请求进入编辑器");
    } catch {
      setStatus("交接失败，预览窗口仍在");
    }
  }
}

void (async () => {
  try {
    await invoke("spike_mode");
  } catch {
    try {
      await productionPreview();
    } catch {
      setStatus("预览失败");
      await invoke("preview_show", { reason: "error" }).catch(() => undefined);
    }
    return;
  }
  try {
    await main();
  } catch {
    setStatus("预览失败");
    await show("error");
  }
})();
