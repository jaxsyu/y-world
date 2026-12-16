import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { ThemeMode } from "@/app/theme";
import { SystemDefaults } from "./SystemDefaults";
import { OpenPreferences } from "./OpenPreferences";
import { IconClose } from "./icons";

type SettingsSection = "general" | "shortcuts" | "about";

interface SettingsDialogProps {
  locale: Locale;
  open: boolean;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onLocaleChange: (locale: Locale) => void;
  onClose: () => void;
  modKey: string;
}

function chord(modKey: string, key: string, shift = false): string {
  if (modKey === "⌘") {
    return shift ? `⌘⇧${key}` : `⌘${key}`;
  }
  return shift ? `Ctrl+Shift+${key}` : `Ctrl+${key}`;
}

export function SettingsDialog({
  locale,
  open,
  themeMode,
  onThemeChange,
  onLocaleChange,
  onClose,
  modKey,
}: SettingsDialogProps) {
  const [version, setVersion] = useState("");
  const [section, setSection] = useState<SettingsSection>("general");

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, open]);

  useEffect(() => {
    if (!open) {
      setSection("general");
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    void getVersion()
      .then((value) => {
        if (!cancelled) {
          setVersion(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVersion("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const shortcuts: { keys: string; label: string }[] = [
    { keys: chord(modKey, "N"), label: t(locale, "shortcutNewMarkdown") },
    { keys: chord(modKey, "N", true), label: t(locale, "shortcutNewDocx") },
    { keys: chord(modKey, "O"), label: t(locale, "shortcutOpen") },
    { keys: chord(modKey, "S"), label: t(locale, "shortcutSave") },
    { keys: chord(modKey, "F"), label: t(locale, "shortcutFind") },
    { keys: chord(modKey, "W"), label: t(locale, "shortcutCloseTab") },
    { keys: chord(modKey, "P", true), label: t(locale, "shortcutCommandPalette") },
    { keys: chord(modKey, "F", true), label: t(locale, "shortcutFocus") },
  ];

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal settings-modal"
        role="dialog"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-header">
          <h2 id="settings-title">{t(locale, "settingsTitle")}</h2>
          <button
            type="button"
            className="modal-close"
            aria-label={t(locale, "dismiss")}
            onClick={onClose}
          >
            <IconClose />
          </button>
        </header>
        <div className="settings-tabs" role="tablist">
          {(
            [
              ["general", "settingsGeneral"],
              ["shortcuts", "shortcuts"],
              ["about", "settingsAbout"],
            ] as const
          ).map(([id, key]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              className={section === id ? "is-selected" : ""}
              onClick={() => setSection(id)}
            >
              {t(locale, key)}
            </button>
          ))}
        </div>
        <div className="settings-body">
          {section === "general" ? (
            <section role="tabpanel">
              {navigator.platform.startsWith("Mac") && (
                <SystemDefaults locale={locale} />
              )}
              <OpenPreferences locale={locale} />
              <p className="settings-label">{t(locale, "theme")}</p>
              <div
                className="settings-segment"
                role="radiogroup"
                aria-label={t(locale, "theme")}
              >
                {(
                  [
                    ["system", "themeSystem"],
                    ["light", "themeLight"],
                    ["dark", "themeDark"],
                  ] as const
                ).map(([mode, key]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={themeMode === mode}
                    className={themeMode === mode ? "is-selected" : ""}
                    onClick={() => onThemeChange(mode)}
                  >
                    {t(locale, key)}
                  </button>
                ))}
              </div>
              <p className="settings-label">{t(locale, "language")}</p>
              <div
                className="settings-segment"
                role="radiogroup"
                aria-label={t(locale, "language")}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={locale === "zh-CN"}
                  className={locale === "zh-CN" ? "is-selected" : ""}
                  onClick={() => onLocaleChange("zh-CN")}
                >
                  中文
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={locale === "en"}
                  className={locale === "en" ? "is-selected" : ""}
                  onClick={() => onLocaleChange("en")}
                >
                  English
                </button>
              </div>
            </section>
          ) : null}
          {section === "shortcuts" ? (
            <section role="tabpanel">
              <ul className="shortcut-list">
                {shortcuts.map((item) => (
                  <li key={item.keys + item.label}>
                    <span>{item.label}</span>
                    <kbd>{item.keys}</kbd>
                  </li>
                ))}
              </ul>
              <p className="muted">{t(locale, "shortcutFooter")}</p>
            </section>
          ) : null}
          {section === "about" ? (
            <section role="tabpanel">
              <p className="settings-about-name">{t(locale, "appName")}</p>
              {version ? (
                <p className="muted">
                  {t(locale, "aboutVersion")} {version}
                  {__YWORLD_BUILD_REV__
                    ? ` · ${t(locale, "aboutBuild")} ${__YWORLD_BUILD_REV__}`
                    : null}
                </p>
              ) : null}
              <p className="muted">{t(locale, "aboutLocal")}</p>
              <p className="muted">{t(locale, "updatesPlaceholder")}</p>
              <p className="muted">{t(locale, "backupNote")}</p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
