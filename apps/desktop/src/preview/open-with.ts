import { invoke } from "@tauri-apps/api/core";

interface AppInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

export async function populate(
  root: HTMLElement,
  fileId: string,
  signal: AbortSignal,
  select: (event: MouseEvent, action: () => Promise<unknown>) => void,
) {
  const apps = await invoke<AppInfo[]>("preview_list_apps", { fileId }).catch(
    () => null,
  );
  if (signal.aborted) return;
  const rows = document.createElement("div");
  rows.className = "app-list";
  function heading(text: string) {
    const label = document.createElement("small");
    label.textContent = text;
    rows.append(label);
  }
  function option(name: string, action: () => Promise<unknown>) {
    const button = document.createElement("button");
    button.type = "button";
    const label = document.createElement("span");
    label.textContent = button.title = name;
    button.append(label);
    button.onclick = (event) => select(event, action);
    return button;
  }
  function application(app: AppInfo) {
    rows.append(
      option(app.name, () =>
        invoke("preview_open_with", { fileId, appId: app.id }),
      ),
    );
  }

  const preferred = apps?.find((app) => app.isDefault);
  if (preferred) {
    heading("系统默认应用");
    application(preferred);
  }
  const others = apps?.filter((app) => !app.isDefault);
  if (others?.length) {
    heading(preferred ? "其他兼容应用" : "兼容应用");
    others.forEach(application);
  }
  if (!apps?.length) heading(apps ? "未找到兼容应用" : "无法获取应用列表");
  const choose = option("选择其他应用…", () =>
    invoke<boolean>("preview_choose_app", { fileId }),
  );
  root.replaceChildren(rows, choose);
}
