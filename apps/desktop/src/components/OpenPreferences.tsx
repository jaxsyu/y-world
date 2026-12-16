import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { t, type Locale } from "@/app/i18n";

type Format = "markdown" | "pdf";
type Preference =
  { mode: "preview" | "edit" } | { mode: "external"; name: string };
type Modes = Record<Format, Preference> & { canChooseApp: boolean };

export function OpenPreferences({ locale }: { locale: Locale }) {
  const [modes, setModes] = useState<Modes>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"openSettingsError" | "openAppError">();
  const latest = useRef<symbol | null>(null);
  const load = useCallback(async () => {
    const request = Symbol();
    latest.current = request;
    try {
      const result = await invoke<Modes>("get_open_preferences");
      if (latest.current === request) {
        setModes(result);
        setError(undefined);
      }
    } catch {
      if (latest.current === request) setError("openSettingsError");
    }
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener("focus", load);
    return () => {
      latest.current = null;
      window.removeEventListener("focus", load);
    };
  }, [load]);

  async function save(format: Format, mode: Preference["mode"]) {
    setSaving(true);
    setError(undefined);
    try {
      const changed = await invoke<boolean>("set_open_preference", {
        format,
        mode,
        prompted: true,
      });
      // The native panel can return focus before Rust finishes saving.
      if (changed) await load();
    } catch (reason) {
      latest.current = null;
      setError(
        mode === "external" && reason !== "save failed"
          ? "openAppError"
          : "openSettingsError",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="open-preferences">
      <p className="settings-label">{t(locale, "openPreferences")}</p>
      {(["markdown", "pdf"] as const).map((format) => {
        const pdf = format === "pdf";
        const selected = modes?.[format];
        const options: [Preference["mode"], string, string][] = [
          [
            "preview",
            t(locale, "openPreview"),
            t(locale, pdf ? "openPdfPreviewHint" : "openPreviewHint"),
          ],
          [
            "edit",
            t(locale, pdf ? "openAnnotate" : "openEdit"),
            t(locale, "openEditHint"),
          ],
        ];
        if (modes?.canChooseApp)
          options.push([
            "external",
            t(locale, "openExternal"),
            t(locale, "openExternalHint"),
          ]);
        return (
          <fieldset disabled={!modes || saving} key={format}>
            <legend>{pdf ? "PDF" : "Markdown"}</legend>
            {options.map(([mode, title, hint]) => (
              <div key={mode}>
                <label>
                  <input
                    type="radio"
                    name={format}
                    value={mode}
                    checked={selected?.mode === mode}
                    onChange={() => void save(format, mode)}
                  />
                  <span>
                    {title}
                    <small>
                      {mode === "external" && selected?.mode === "external"
                        ? selected.name
                        : hint}
                    </small>
                  </span>
                </label>
                {mode === "external" && selected?.mode === "external" && (
                  <button type="button" onClick={() => void save(format, mode)}>
                    {t(locale, "openChangeApp")}
                  </button>
                )}
              </div>
            ))}
          </fieldset>
        );
      })}
      {error && <p role="alert">{t(locale, error)}</p>}
    </div>
  );
}
