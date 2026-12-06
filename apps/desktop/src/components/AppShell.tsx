import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyTheme, loadThemeMode, saveThemeMode, type ThemeMode } from "@/app/theme";
import { loadLocale, saveLocale, t, type Locale } from "@/app/i18n";
import { useAppStore } from "@/app/store";
import {
  closeFileSession,
  listRecents,
  listRecoverySnapshots,
  pickOpenFiles,
  registerPaths,
  takePendingOpenPaths,
  type RecentEntryDto,
  type RecoveryListing,
} from "@/services/file-service";
import type { OutlineItem } from "@/core/document-engine";
import { EngineHost } from "./EngineHost";
import { OutlinePanel } from "./OutlinePanel";
import { RecoveryModal } from "./RecoveryModal";
import { FileServicePanel } from "./FileServicePanel";

export function AppShell() {
  const files = useAppStore((s) => s.files);
  const tabs = useAppStore((s) => s.tabs);
  const activeFileId = useAppStore((s) => s.activeFileId);
  const sidebarPanel = useAppStore((s) => s.sidebarPanel);
  const findQuery = useAppStore((s) => s.findQuery);
  const addOpened = useAppStore((s) => s.addOpened);
  const setActive = useAppStore((s) => s.setActive);
  const closeTab = useAppStore((s) => s.closeTab);
  const setSidebarPanel = useAppStore((s) => s.setSidebarPanel);
  const outlineNavigate = useAppStore((s) => s.outlineNavigate);
  const setOutlineNavigate = useAppStore((s) => s.setOutlineNavigate);

  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [recents, setRecents] = useState<RecentEntryDto[]>([]);
  const [recoveryItems, setRecoveryItems] = useState<RecoveryListing[] | null>(
    null,
  );
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);

  useEffect(() => {
    setOutlineItems([]);
    setOutlineNavigate(null);
  }, [activeFileId, setOutlineNavigate]);

  const refreshRecents = useCallback(async () => {
    const list = await listRecents();
    setRecents(list);
  }, []);

  const openPaths = useCallback(
    async (paths: string[]) => {
      const opened = await registerPaths(paths);
      if (opened.length) {
        addOpened(opened);
      }
      await refreshRecents();
    },
    [addOpened, refreshRecents],
  );

  useEffect(() => {
    applyTheme(themeMode);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (loadThemeMode() === "system") {
        applyTheme("system");
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themeMode]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "drop") {
          await openPaths(event.payload.paths);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, [openPaths]);

  useEffect(() => {
    void (async () => {
      const pending = await takePendingOpenPaths();
      if (pending.length) {
        await openPaths(pending);
      }
      const snapshots = await listRecoverySnapshots();
      if (snapshots.length > 0) {
        setRecoveryItems(snapshots);
      }
      await refreshRecents();
    })();
  }, [openPaths, refreshRecents]);

  const handleCloseTabRef = useRef<(fileId: string) => Promise<void>>(async () => {});
  handleCloseTabRef.current = async (fileId: string) => {
    closeTab(fileId);
    try {
      await closeFileSession(fileId);
    } catch {
      /* session may already be closed */
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "w" && activeFileId) {
        e.preventDefault();
        void handleCloseTabRef.current(activeFileId);
      }
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSidebarPanel("find");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeFileId, setSidebarPanel]);

  const openPicker = async () => {
    const opened = await pickOpenFiles();
    if (opened.length) {
      addOpened(opened);
      await refreshRecents();
    }
  };

  const onThemeChange = (mode: ThemeMode) => {
    setThemeMode(mode);
    saveThemeMode(mode);
    applyTheme(mode);
  };

  const onLocaleChange = (next: Locale) => {
    setLocale(next);
    saveLocale(next);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="app-brand">{t(locale, "appName")}</span>
        <div className="tab-bar" role="tablist">
          {tabs.map((tab) => {
            const file = files.find((f) => f.fileId === tab.fileId);
            if (!file) {
              return null;
            }
            return (
              <button
                key={tab.fileId}
                type="button"
                role="tab"
                aria-selected={tab.fileId === activeFileId}
                className={
                  tab.fileId === activeFileId ? "tab active" : "tab"
                }
                onClick={() => setActive(tab.fileId)}
              >
                {file.displayName}
                {tab.dirty ? <span className="dirty-dot" title={t(locale, "dirty")} /> : null}
                <span
                  className="tab-close"
                  role="button"
                  tabIndex={0}
                  aria-label={t(locale, "closeTab")}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleCloseTabRef.current(tab.fileId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.stopPropagation();
                      void handleCloseTabRef.current(tab.fileId);
                    }
                  }}
                >
                  ×
                </span>
              </button>
            );
          })}
        </div>
        <div className="header-actions">
          <button type="button" onClick={() => void openPicker()}>
            {t(locale, "openFile")}
          </button>
        </div>
      </header>
      <div className="app-body">
        <aside className="sidebar">
          <nav className="sidebar-nav">
            <button
              type="button"
              className={sidebarPanel === "recents" ? "active" : ""}
              onClick={() => setSidebarPanel("recents")}
            >
              {t(locale, "openRecent")}
            </button>
            <button
              type="button"
              className={sidebarPanel === "outline" ? "active" : ""}
              onClick={() => setSidebarPanel("outline")}
            >
              {t(locale, "outline")}
            </button>
            <button
              type="button"
              className={sidebarPanel === "find" ? "active" : ""}
              onClick={() => setSidebarPanel("find")}
            >
              {t(locale, "find")}
            </button>
          </nav>
          {sidebarPanel === "recents" ? (
            <ul className="file-list">
              {recents.map((r) => (
                <li key={r.path}>
                  <button
                    type="button"
                    onClick={() => void openPaths([r.path])}
                  >
                    {r.displayName}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {sidebarPanel === "outline" ? (
            <OutlinePanel
              locale={locale}
              items={outlineItems}
              onItemClick={(item) => outlineNavigate?.(item)}
            />
          ) : null}
          {sidebarPanel === "find" ? (
            <FindPanel locale={locale} />
          ) : null}
          <div className="sidebar-settings">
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
          </div>
          {import.meta.env.DEV ? <FileServicePanel locale={locale} /> : null}
        </aside>
        <main className="main">
          {files.length === 0 ? (
            <p className="empty-state">{t(locale, "noDocument")}</p>
          ) : (
            files.map((file) => {
              const isActive = file.fileId === activeFileId;
              const keepAlive =
                file.format === "markdown" ? true : isActive;
              if (!keepAlive) {
                return null;
              }
              return (
                <div
                  key={file.fileId}
                  className="engine-host-pane"
                  hidden={!isActive}
                >
                  <EngineHost
                    file={file}
                    locale={locale}
                    findQuery={findQuery}
                    onOutlineChange={
                      isActive ? setOutlineItems : () => {}
                    }
                    onRegisterOutlineNavigator={
                      isActive ? setOutlineNavigate : undefined
                    }
                  />
                </div>
              );
            })
          )}
        </main>
      </div>
      {recoveryItems ? (
        <RecoveryModal
          locale={locale}
          items={recoveryItems}
          onDone={() => setRecoveryItems(null)}
        />
      ) : null}
    </div>
  );
}

function FindPanel({ locale }: { locale: Locale }) {
  const findQuery = useAppStore((s) => s.findQuery);
  const setFindQuery = useAppStore((s) => s.setFindQuery);
  return (
    <div className="find-panel">
      <input
        type="search"
        value={findQuery}
        placeholder={t(locale, "find")}
        onChange={(e) => setFindQuery(e.target.value)}
      />
    </div>
  );
}