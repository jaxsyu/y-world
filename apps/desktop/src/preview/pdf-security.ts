import type { Reader } from "./pdf/reader";

export function allowAnnotation(allowed: boolean) {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#edit, #prompt-edit",
  )) {
    button.disabled = !allowed;
  }
}

// No form submission, storage, clipboard or Tauri IPC. The sole recipient
// is the reader in this WebView. Clear the field on every exit path.
export function askPassword(
  host: HTMLElement,
  signal: AbortSignal,
  incorrect: boolean,
) {
  return new Promise<string | null>((resolve) => {
    if (signal.aborted) return resolve(null);
    const panel = document.createElement("div");
    panel.className = "pdf-password";
    const label = document.createElement("label");
    label.textContent = "此 PDF 需要密码";
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "off";
    input.placeholder = "输入打开密码";
    label.append(input);
    const message = document.createElement("div");
    message.setAttribute("role", "status");
    message.textContent = incorrect
      ? "密码不正确，请重新输入。"
      : "密码仅用于本次预览。此文件暂不支持进入批注。";
    const cancel = document.createElement("button");
    cancel.textContent = "取消";
    const submit = document.createElement("button");
    submit.textContent = "打开预览";
    const finish = (value: string | null) => {
      input.value = "";
      panel.remove();
      signal.removeEventListener("abort", stop);
      resolve(value);
    };
    const stop = () => finish(null);
    const confirm = () => {
      if (input.value.length) finish(input.value);
      else input.focus();
    };
    panel.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") stop();
      if (event.target === input && event.key === "Enter") confirm();
    };
    cancel.onclick = stop;
    submit.onclick = confirm;
    signal.addEventListener("abort", stop, { once: true });
    panel.append(label, message, cancel, submit);
    host.replaceChildren(panel);
    input.focus();
  });
}

export function showSecurity(
  signature: Reader["signature"],
  protectedFile: boolean,
  signal: AbortSignal,
) {
  const messages: string[] = [];
  if (protectedFile) messages.push("已用密码打开，仅可预览。");
  if (signature === "present")
    messages.push("检测到数字签名，未验证有效性。修改并保存后，签名可能失效。");
  if (signature === "unknown") messages.push("无法确定此 PDF 的签名状态。");
  if (!messages.length) return;
  const notice = document.createElement("div");
  notice.id = "pdf-security";
  notice.setAttribute("role", "status");
  notice.textContent = messages.join(" ");
  document.getElementById("workspace")!.before(notice);
  signal.addEventListener("abort", () => notice.remove(), { once: true });
}
