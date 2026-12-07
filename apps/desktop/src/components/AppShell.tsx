import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyTheme, loadThemeMode, saveThemeMode, type ThemeMode } from "@/app/theme";
import { loadLocale, saveLocale, t, type Locale } from "@/app/i18n";
import { useAppStore } from "@/app/store";
import {
  closeFileSession,
  listRecents,
  listRecoverySnapshots,
  pickOpenFiles,
  pickSavePath,
  registerPaths,
  takePendingOpenPaths,
  writeBytesToPath,
  type RecentEntryDto,
  type RecoveryListing,
} from "@/services/file-service";
import type { OutlineItem } from "@/core/document-engine";
import { encodeMarkdownUtf8 } from "@/core/markdown-encoding";
import {
  markdownExportFilename,
  markdownToExportHtml,
} from "@/core/markdown-export";
import { splitFrontMatter } from "@/core/markdown-front-matter";
import { EngineHost } from "./EngineHost";
import { OutlinePanel } from "./OutlinePanel";
import { RecoveryModal } from "./RecoveryModal";
import { FileServicePanel } from "./FileServicePanel";
import { SettingsDialog } from "./SettingsDialog";
import { CommandPalette, type CommandAction } from "./CommandPalette";

export function AppShell() {
  const files = useAppStore((s) => s.files);
  const tabs = useAppStore((s) => s.tabs);
  const activeFileId = useAppStore((s) => s.activeFileId);
  const sidebarPanel = useAppStore((s) => s.sidebarPanel);
  const findQuery = useAppStore((s) => s.findQuery);
  const focusMode = useAppStore((s) => s.focusMode);
  const addOpened = useAppStore((s) => s.addOpened);
  const setActive = useAppStore((s) => s.setActive);
  const closeTab = useAppStore((s) => s.closeTab);
  const setSidebarPanel = useAppStore((s) => s.setSidebarPanel);
  const outlineNavigate = useAppStore((s) => s.outlineNavigate);
  const setOutlineNavigate = useAppStore((s) => s.setOutlineNavigate);
  const setFocusMode = useAppStore((s) => s.setFocusMode);
  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [recents, setRecents] = useState<RecentEntryDto[]>([]);
  const [recoveryItems, setRecoveryItems] = useState<RecoveryListing[] | null>(
    null,
  );
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const saveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const markdownExportRef = useRef<
    (() => { serialized: string; displayName: string } | null) | null
  >(null);

  const activeFile = files.find((f) => f.fileId === activeFileId) ?? null;
  const modKey =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
      ? "⌘"
      : "Ctrl";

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

  const openPicker = useCallback(async () => {
    const opened = await pickOpenFiles();
    if (opened.length) {
      addOpened(opened);
      await refreshRecents();
    }
  }, [addOpened, refreshRecents]);

  const onThemeChange = (mode: ThemeMode) => {
    setThemeMode(mode);
    saveThemeMode(mode);
    applyTheme(mode);
  };

  const onLocaleChange = (next: Locale) => {
    setLocale(next);
    saveLocale(next);
  };

  const exportMarkdownFile = useCallback(
    async (asHtml: boolean) => {
      const data = markdownExportRef.current?.();
      if (!data) {
        return;
      }
      const ext = asHtml ? "html" : "md";
      const suggested = markdownExportFilename(data.displayName, ext);
      const path = await pickSavePath(suggested, ext);
      if (!path) {
        return;
      }
      const split = splitFrontMatter(data.serialized);
      const bytes = asHtml
        ? encodeMarkdownUtf8(
            markdownToExportHtml(
              split.body,
              split.frontMatter,
              data.displayName,
            ),
          )
        : encodeMarkdownUtf8(data.serialized);
      await writeBytesToPath(path, bytes);
      await openPaths([path]);
    },
    [openPaths],
  );

  const handlePdfExportCopy = useCallback(
    async (bytes: Uint8Array) => {
      const name = activeFile?.displayName ?? "document.pdf";
      const suggested = name.replace(/\.pdf$/i, "") + "-copy.pdf";
      const path = await pickSavePath(suggested, "pdf");
      if (!path) {
        return;
      }
      await writeBytesToPath(path, bytes);
      await openPaths([path]);
    },
    [activeFile?.displayName, openPaths],
  );

  const commandActions = useMemo((): CommandAction[] => {
    const actions: CommandAction[] = [
      {
        id: "open",
        label: t(locale, "openFile"),
        run: () => void openPicker(),
      },
      {
        id: "save",
        label: t(locale, "save"),
        run: () => void saveHandlerRef.current?.(),
      },
      {
        id: "find",
        label: t(locale, "find"),
        run: () => setSidebarPanel("find"),
      },
      {
        id: "outline",
        label: t(locale, "outline"),
        run: () => setSidebarPanel("outline"),
      },
      {
        id: "settings",
        label: t(locale, "settings"),
        run: () => setSettingsOpen(true),
      },
      {
        id: "focus",
        label: focusMode
          ? t(locale, "focusModeExit")
          : t(locale, "focusMode"),
        run: () => setFocusMode(!focusMode),
      },
    ];
    if (activeFile?.format === "markdown") {
      actions.push(
        {
          id: "export-md",
          label: t(locale, "exportMarkdown"),
          run: () => void exportMarkdownFile(false),
        },
        {
          id: "export-html",
          label: t(locale, "exportHtml"),
          run: () => void exportMarkdownFile(true),
        },
      );
    }
    if (activeFile?.format === "pdf") {
      actions.push({
        id: "thumbnails",
        label: t(locale, "pdfThumbnails"),
        run: () => setSidebarPanel("thumbnails"),
      });
    }
    return actions;
  }, [
    activeFile?.format,
    exportMarkdownFile,
    focusMode,
    locale,
    setFocusMode,
    openPicker,
    setSidebarPanel,
  ]);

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
      if (mod && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void openPicker();
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveHandlerRef.current?.();
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeFileId, openPicker, setSidebarPanel]);

  const showPdfThumbnails =
    activeFile?.format === "pdf" && sidebarPanel === "thumbnails";

  return (
    <div
      className={
        focusMode ? "app-shell app-shell--focus" : "app-shell"
      }
    >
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
                {tab.dirty ? (
                  <span className="dirty-dot" title={t(locale, "dirty")} />
                ) : null}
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
          <button type="button" onClick={() => setSettingsOpen(true)}>
            {t(locale, "settings")}
          </button>
          <button type="button" onClick={() => setPaletteOpen(true)}>
            {t(locale, "commandPalette")}
          </button>
        </div>
      </header>
      <div className="app-body">
        {!focusMode ? (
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
              {activeFile?.format === "pdf" ? (
                <button
                  type="button"
                  className={sidebarPanel === "thumbnails" ? "active" : ""}
                  onClick={() => setSidebarPanel("thumbnails")}
                >
                  {t(locale, "pdfThumbnails")}
                </button>
              ) : null}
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
            {sidebarPanel === "thumbnails" && activeFile?.format === "pdf" ? (
              <p className="muted sidebar-hint">{t(locale, "pdfThumbnails")}</p>
            ) : null}
            {import.meta.env.DEV ? <FileServicePanel locale={locale} /> : null}
          </aside>
        ) : null}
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
                    isActive={isActive}
                    locale={locale}
                    findQuery={findQuery}
                    onOutlineChange={
                      isActive ? setOutlineItems : () => {}
                    }
                    onRegisterOutlineNavigator={
                      isActive ? setOutlineNavigate : undefined
                    }
                    onRegisterSaveHandler={(handler) => {
                      if (isActive) {
                        saveHandlerRef.current = handler;
                      }
                    }}
                    onRegisterMarkdownExport={(getter) => {
                      if (isActive) {
                        markdownExportRef.current = getter;
                      }
                    }}
                    showPdfThumbnails={
                      isActive && showPdfThumbnails
                    }
                    onPdfExportCopy={
                      isActive ? handlePdfExportCopy : undefined
                    }
                  />
                </div>
              );
            })
          )}
        </main>
      </div>
      {focusMode ? (
        <button
          type="button"
          className="focus-exit-fab"
          onClick={() => setFocusMode(false)}
        >
          {t(locale, "focusModeExit")}
        </button>
      ) : null}
      <SettingsDialog
        locale={locale}
        open={settingsOpen}
        themeMode={themeMode}
        onThemeChange={onThemeChange}
        onLocaleChange={onLocaleChange}
        onClose={() => setSettingsOpen(false)}
        modKey={modKey}
      />
      <CommandPalette
        locale={locale}
        open={paletteOpen}
        actions={commandActions}
        onClose={() => setPaletteOpen(false)}
      />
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