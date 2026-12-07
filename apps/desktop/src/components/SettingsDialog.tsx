import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { ThemeMode } from "@/app/theme";

interface SettingsDialogProps {
  locale: Locale;
  open: boolean;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onLocaleChange: (locale: Locale) => void;
  onClose: () => void;
  modKey: string;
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
  if (!open) {
    return null;
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal settings-modal"
        role="dialog"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <h2 id="settings-title">{t(locale, "settingsTitle")}</h2>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="settings-body">
          <label>
            {t(locale, "theme")}
            <select
              value={themeMode}
              onChange={(e) => onThemeChange(e.target.value as ThemeMode)}
            >
              <option value="system">{t(locale, "themeSystem")}</option>
              <option value="light">{t(locale, "themeLight")}</option>
              <option value="dark">{t(locale, "themeDark")}</option>
            </select>
          </label>
          <label>
            {t(locale, "language")}
            <select
              value={locale}
              onChange={(e) => onLocaleChange(e.target.value as Locale)}
            >
              <option value="zh-CN">中文</option>
              <option value="en">English</option>
            </select>
          </label>
          <section>
            <h3>{t(locale, "shortcuts")}</h3>
            <ul className="shortcut-list">
              <li>
                <kbd>{modKey}+S</kbd> {t(locale, "shortcutSave")}
              </li>
              <li>
                <kbd>{modKey}+O</kbd> {t(locale, "shortcutOpen")}
              </li>
              <li>
                <kbd>{modKey}+F</kbd> {t(locale, "shortcutFind")}
              </li>
              <li>
                <kbd>{modKey}+W</kbd> {t(locale, "shortcutCloseTab")}
              </li>
              <li>
                <kbd>{modKey}+Shift+P</kbd> {t(locale, "shortcutCommandPalette")}
              </li>
            </ul>
          </section>
          <p className="muted">{t(locale, "backupNote")}</p>
          <p className="muted">{t(locale, "updatesPlaceholder")}</p>
        </div>
      </div>
    </div>
  );
}