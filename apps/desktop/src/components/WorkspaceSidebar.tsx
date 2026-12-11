import { useMemo, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { TabState } from "@/app/store";
import type { OpenedFile } from "@/core/document-engine";
import { formatFromPath } from "@/core/format";
import type { RecentEntryDto } from "@/services/file-service";
import { IconSearch, IconSettings } from "./icons";
import {
  formatMark,
  matchesQuery,
  openFileMeta,
  recentWhen,
} from "./workspace-file";

interface WorkspaceSidebarProps {
  locale: Locale;
  modKey: string;
  files: OpenedFile[];
  tabs: TabState[];
  activeFileId: string | null;
  recents: RecentEntryDto[];
  searchRef: RefObject<HTMLInputElement | null>;
  settingsRef: RefObject<HTMLButtonElement | null>;
  onActivate: (fileId: string) => void;
  onClose: (fileId: string) => void;
  onOpenRecent: (path: string) => void;
  onForget: (path: string) => void;
  onSettings: () => void;
  width: number;
  onWidth: (width: number) => number;
  onWidthCommit: (width: number) => void;
}

export function WorkspaceSidebar({
  locale,
  modKey,
  files,
  tabs,
  activeFileId,
  recents,
  searchRef,
  settingsRef,
  onActivate,
  onClose,
  onOpenRecent,
  onForget,
  onSettings,
  width,
  onWidth,
  onWidthCommit,
}: WorkspaceSidebarProps) {
  const [query, setQuery] = useState("");
  const shortcut = modKey === "⌘" ? "⌘K" : "Ctrl K";
  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) {
      counts.set(file.displayName, (counts.get(file.displayName) ?? 0) + 1);
    }
    return counts;
  }, [files]);

  const openItems = tabs.flatMap((tab) => {
    const file = files.find((item) => item.fileId === tab.fileId);
    if (!file || !matchesQuery(query, file.displayName)) {
      return [];
    }
    return [{ tab, file }];
  });
  const recentItems = recents.filter((entry) =>
    matchesQuery(query, entry.displayName),
  );
  const searching = query.trim().length > 0;

  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    let latest = startWidth;
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "col-resize";
    const move = (pointer: PointerEvent) => {
      latest = onWidth(startWidth + pointer.clientX - startX);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      document.body.style.cursor = previousCursor;
      onWidthCommit(latest);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  return (
    <aside
      className="ws-sidebar"
      style={{ width, flexBasis: width }}
      aria-label={t(locale, "appName")}
    >
      <label className="ws-search">
        <IconSearch />
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder={t(locale, "searchFiles")}
          aria-label={t(locale, "searchFiles")}
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="ws-search-key">{shortcut}</span>
      </label>
      <div className="ws-sidebar-scroll">
        <section className="ws-section" aria-labelledby="ws-open-heading">
          <div className="ws-section-head">
            <h2 id="ws-open-heading">{t(locale, "openFilesHeading")}</h2>
            <span className="ws-section-count">{openItems.length}</span>
          </div>
          {openItems.length === 0 ? (
            <p className="ws-empty">
              {searching
                ? t(locale, "openFilesNoMatch")
                : t(locale, "openFilesEmpty")}
            </p>
          ) : (
            <ul className="ws-file-list">
              {openItems.map(({ tab, file }) => {
                const active = file.fileId === activeFileId;
                const meta = openFileMeta(locale, tab);
                const duplicate = (nameCounts.get(file.displayName) ?? 0) > 1;
                const detail =
                  duplicate && file.parentName
                    ? `${meta} · ${file.parentName}`
                    : meta;
                return (
                  <li key={file.fileId}>
                    <div className={active ? "ws-file is-active" : "ws-file"}>
                      <button
                        type="button"
                        className="ws-file-main"
                        aria-current={active ? "true" : undefined}
                        onClick={() => onActivate(file.fileId)}
                      >
                        <span className="ws-file-marker" />
                        <span className={`ws-type is-${file.format}`}>
                          {formatMark(file.format)}
                        </span>
                        <span className="ws-file-copy">
                          <span className="ws-file-name">
                            {file.displayName}
                          </span>
                          <span className="ws-file-meta">{detail}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="ws-file-close"
                        aria-label={t(locale, "closeTab")}
                        onClick={() => onClose(file.fileId)}
                      >
                        ×
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section
          className="ws-section ws-section-recent"
          aria-labelledby="ws-recent-heading"
        >
          <div className="ws-section-head">
            <h2 id="ws-recent-heading">{t(locale, "recentFilesHeading")}</h2>
          </div>
          {recentItems.length === 0 ? (
            <p className="ws-empty">
              {searching
                ? t(locale, "recentFilesNoMatch")
                : t(locale, "recentFilesEmpty")}
            </p>
          ) : (
            <ul className="ws-file-list">
              {recentItems.map((entry) => {
                const format = formatFromPath(entry.path);
                return (
                  <li key={entry.path}>
                    <div className="ws-file">
                      <button
                        type="button"
                        className="ws-file-main"
                        title={entry.path}
                        onClick={() => onOpenRecent(entry.path)}
                      >
                        <span className="ws-file-marker" />
                        <span className={`ws-type is-${format}`}>
                          {formatMark(format)}
                        </span>
                        <span className="ws-file-copy">
                          <span className="ws-file-name">
                            {entry.displayName}
                          </span>
                          <span className="ws-file-meta">
                            {recentWhen(locale, entry.openedAtUnix)}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="ws-file-forget"
                        aria-label={t(locale, "removeRecent")}
                        onClick={() => onForget(entry.path)}
                      >
                        ×
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <div className="ws-sidebar-foot">
        <button
          ref={settingsRef}
          type="button"
          className="ws-settings"
          aria-label={t(locale, "settings")}
          title={t(locale, "settings")}
          onClick={onSettings}
        >
          <IconSettings />
        </button>
      </div>
      <div
        className="ws-resize"
        role="separator"
        aria-orientation="vertical"
        aria-valuemin={180}
        aria-valuemax={480}
        aria-valuenow={Math.round(width)}
        aria-label={t(locale, "fileSidebarResize")}
        tabIndex={0}
        onPointerDown={resize}
        onKeyDown={(event) => {
          let step = 0;
          if (event.key === "ArrowLeft") {
            step = -16;
          } else if (event.key === "ArrowRight") {
            step = 16;
          }
          if (!step) {
            return;
          }
          event.preventDefault();
          const next = onWidth(width + step);
          onWidthCommit(next);
        }}
      />
    </aside>
  );
}
