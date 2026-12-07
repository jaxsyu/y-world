import { useEffect, useRef } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import { formatFromPath } from "@/core/format";
import { parentFolderName } from "@/core/path-label";
import type { RecentEntryDto } from "@/services/file-service";

interface PlusMenuProps {
  locale: Locale;
  open: boolean;
  recents: RecentEntryDto[];
  onClose: () => void;
  onNewMarkdown: () => void;
  onNewDocx: () => void;
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
  onForget: (path: string) => void;
}

export function PlusMenu({
  locale,
  open,
  recents,
  onClose,
  onNewMarkdown,
  onNewDocx,
  onOpen,
  onOpenRecent,
  onForget,
}: PlusMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const first = menuRef.current?.querySelector<HTMLButtonElement>(
      "[data-menu-item='true']",
    );
    first?.focus();
  }, [open]);

  if (!open) {
    return null;
  }

  const move = (current: HTMLButtonElement, direction: 1 | -1) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        "[data-menu-item='true']",
      ) ?? [],
    );
    const index = items.indexOf(current);
    const next = items[index + direction] ?? items[direction === 1 ? 0 : items.length - 1];
    next?.focus();
  };

  return (
    <div
      ref={menuRef}
      className="plus-menu"
      role="menu"
      aria-label={t(locale, "plusMenu")}
      onKeyDown={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLButtonElement)) {
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          move(target, 1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          move(target, -1);
        }
      }}
    >
      <button type="button" role="menuitem" data-menu-item="true" onClick={onNewMarkdown}>
        {t(locale, "newMarkdown")}
      </button>
      <button type="button" role="menuitem" data-menu-item="true" onClick={onNewDocx}>
        <span>{t(locale, "newDocx")}</span>
        <span className="plus-hint">{t(locale, "newDocxHint")}</span>
      </button>
      <button type="button" role="menuitem" data-menu-item="true" onClick={onOpen}>
        {t(locale, "openFile")}
      </button>
      <div className="plus-recents">
        {recents.length === 0 ? (
          <p className="muted">{t(locale, "recentEmpty")}</p>
        ) : (
          recents.map((entry) => {
            const unsupported = formatFromPath(entry.path) === "unknown";
            return (
            <div
              key={entry.path}
              className={unsupported ? "plus-recent is-unsupported" : "plus-recent"}
            >
              <button
                type="button"
                role="menuitem"
                data-menu-item="true"
                className="plus-recent-open"
                title={entry.path}
                aria-disabled={unsupported}
                onClick={() => {
                  if (!unsupported) {
                    onOpenRecent(entry.path);
                  }
                }}
              >
                <span className="plus-recent-name">{entry.displayName}</span>
                <span className="plus-recent-parent">
                  {parentFolderName(entry.path)}
                </span>
              </button>
              <button
                type="button"
                className="plus-recent-forget"
                aria-label={t(locale, "removeRecent")}
                onClick={() => onForget(entry.path)}
              >
                {t(locale, "removeRecent")}
              </button>
            </div>
            );
          })
        )}
      </div>
    </div>
  );
}
