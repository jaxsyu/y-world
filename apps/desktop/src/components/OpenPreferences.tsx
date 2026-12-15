import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { Locale } from "@/app/i18n";

type Format = "markdown" | "pdf";
type Mode = "preview" | "edit";
type Modes = Record<Format, Mode>;

export function OpenPreferences({ locale }: { locale: Locale }) {
  const zh = locale === "zh-CN";
  const [modes, setModes] = useState<Modes>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    function load() {
      void invoke<Modes>("get_open_preferences")
        .then((result) => {
          if (active) {
            setModes(result);
            setFailed(false);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, []);
  async function save(format: Format, mode: Mode) {
    setSaving(true);
    try {
      await invoke("set_open_preference", { format, mode, prompted: true });
      setModes((prev) => prev && { ...prev, [format]: mode });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="open-preferences">
      <p className="settings-label">{zh ? "打开方式" : "Open with"}</p>
      {(["markdown", "pdf"] as const).map((format) => (
        <fieldset disabled={!modes || saving} key={format}>
          <legend>{format === "pdf" ? "PDF" : "Markdown"}</legend>
          {(["preview", "edit"] as const).map((mode) => (
            <label key={mode}>
              <input
                type="radio"
                name={format}
                checked={modes?.[format] === mode}
                onChange={() => void save(format, mode)}
              />
              <span>
                {mode === "preview"
                  ? zh
                    ? "预览"
                    : "Preview"
                  : zh
                    ? "直接编辑"
                    : "Edit directly"}
                <small>
                  {mode === "preview"
                    ? format === "pdf"
                      ? zh
                        ? "先显示批注入口，暂不渲染 PDF。"
                        : "Show the annotation shortcut only."
                      : zh
                        ? "在独立窗口只读浏览。"
                        : "Read in a separate window."
                    : zh
                      ? "直接打开主窗口中的标签。"
                      : "Open a tab in the main window."}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      {failed && (
        <p role="alert">
          {zh ? "无法读取或保存打开方式" : "Could not load or save preferences"}
        </p>
      )}
    </div>
  );
}
