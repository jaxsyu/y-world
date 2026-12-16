import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { t, type Locale } from "@/app/i18n";

// Lower bits are current defaults, upper bits indicate unavailable file types.
const formats = [
  ["markdown", "Markdown (.md, .markdown)", 1],
  ["pdf", "PDF (.pdf)", 2],
] as const;

export function SystemDefaults({ locale }: { locale: Locale }) {
  const [status, setStatus] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const latest = useRef<symbol | null>(null);
  const changing = useRef(false);
  const load = useCallback(async (format?: "markdown" | "pdf") => {
    if (changing.current) return;
    const request = Symbol();
    latest.current = request;
    changing.current = !!format;
    setBusy(true);
    try {
      const result = await invoke<number>("system_defaults", { format });
      if (latest.current === request) {
        setStatus(result);
        setError(false);
      }
    } catch {
      if (latest.current === request) setError(true);
    } finally {
      if (latest.current === request) {
        changing.current = false;
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    const refresh = () => void load();
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      latest.current = null;
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

  return (
    <div className="system-defaults">
      <p className="settings-label">{t(locale, "systemDefaults")}</p>
      {formats.map(([format, title, bit]) => {
        const current = !!((status ?? 0) & bit);
        const unavailable = !!((status ?? 0) & (bit << 2));
        return (
          <div key={format}>
            <span>{title}</span>
            {current || unavailable ? (
              <span>
                {t(locale, current ? "defaultCurrent" : "defaultUnavailable")}
              </span>
            ) : (
              <button
                type="button"
                aria-label={title + " · " + t(locale, "defaultSet")}
                disabled={busy || status === undefined}
                onClick={() => void load(format)}
              >
                {t(locale, "defaultSet")}
              </button>
            )}
          </div>
        );
      })}
      <small>{t(locale, "defaultHint")}</small>
      {error && <p role="alert">{t(locale, "defaultFailed")}</p>}
    </div>
  );
}
