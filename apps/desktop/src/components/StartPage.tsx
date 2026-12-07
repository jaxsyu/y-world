import type { RefObject } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import { formatFromPath, formatLabel } from "@/core/format";
import { recentGroup, type RecentGroupId } from "@/core/recent-groups";
import type { RecentEntryDto } from "@/services/file-service";
import { IconSettings } from "./icons";

interface StartPageProps {
  locale: Locale;
  modKey: string;
  recents: RecentEntryDto[];
  notice: string | null;
  settingsRef: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
  onNewMarkdown: () => void;
  onNewDocx: () => void;
  onOpenRecent: (path: string) => void;
  onForget: (path: string) => void;
  onSettings: () => void;
}

const GROUP_ORDER: RecentGroupId[] = ["today", "week", "earlier"];

function groupLabel(locale: Locale, id: RecentGroupId): string {
  if (id === "today") {
    return t(locale, "recentToday");
  }
  if (id === "week") {
    return t(locale, "recentWeek");
  }
  return t(locale, "recentEarlier");
}

export function StartPage({
  locale,
  modKey,
  recents,
  notice,
  settingsRef,
  onOpen,
  onNewMarkdown,
  onNewDocx,
  onOpenRecent,
  onForget,
  onSettings,
}: StartPageProps) {
  const weekStartsOn: 0 | 1 = locale === "en" ? 0 : 1;
  const now = new Date();
  const grouped = GROUP_ORDER.map((id) => ({
    id,
    items: recents
      .filter((entry) => recentGroup(entry.openedAtUnix, now, weekStartsOn) === id)
      .sort((a, b) => b.openedAtUnix - a.openedAtUnix),
  })).filter((group) => group.items.length > 0);

  const plain = (letter: string) =>
    modKey === "⌘" ? `${modKey}${letter}` : `${modKey}+${letter}`;
  const shiftN = modKey === "⌘" ? "⌘⇧N" : "Ctrl+Shift+N";

  return (
    <div className="start-page">
      <button
        ref={settingsRef}
        type="button"
        className="icon-btn start-settings"
        aria-label={t(locale, "settings")}
        onClick={onSettings}
      >
        <IconSettings />
      </button>
      <div className="start-column">
        <h1>{t(locale, "appName")}</h1>
        <p className="start-tagline">{t(locale, "startTagline")}</p>
        <div className="start-actions">
          <button type="button" className="start-open" onClick={onOpen}>
            {t(locale, "openFile")}
          </button>
          <span className="start-shortcut">{plain("O")}</span>
          <button type="button" className="start-secondary" onClick={onNewMarkdown}>
            {t(locale, "newMarkdown")}
          </button>
          <span className="start-shortcut">{plain("N")}</span>
          <button type="button" className="start-secondary" onClick={onNewDocx}>
            {t(locale, "newDocx")}
          </button>
          <span className="start-hint">{t(locale, "newDocxHint")}</span>
          <span className="start-shortcut">{shiftN}</span>
        </div>
        {notice ? <p className="error start-notice">{notice}</p> : null}
        {grouped.length === 0 ? (
          <p className="muted start-empty">{t(locale, "recentEmptyStart")}</p>
        ) : (
          grouped.map((group) => (
            <section key={group.id}>
              <h2 className="start-group">{groupLabel(locale, group.id)}</h2>
              <ul className="start-recents">
                {group.items.map((entry) => {
                  const format = formatFromPath(entry.path);
                  const unsupported = format === "unknown";
                  return (
                    <li
                      key={entry.path}
                      className={
                        unsupported ? "start-recent is-unsupported" : "start-recent"
                      }
                    >
                      <button
                        type="button"
                        className="start-recent-open"
                        title={entry.path}
                        aria-disabled={unsupported}
                        onClick={() => {
                          if (!unsupported) {
                            onOpenRecent(entry.path);
                          }
                        }}
                      >
                        <span className="start-recent-line">
                          <span className="start-mark">
                            {unsupported
                              ? t(locale, "unsupportedBadge")
                              : formatLabel(format)}
                          </span>
                          <span className="start-name">{entry.displayName}</span>
                        </span>
                        <span className="start-path">{entry.path}</span>
                      </button>
                      <button
                        type="button"
                        className="start-forget"
                        aria-label={t(locale, "removeRecent")}
                        onClick={() => onForget(entry.path)}
                      >
                        {t(locale, "removeRecent")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
