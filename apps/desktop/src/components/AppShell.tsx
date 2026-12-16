import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  beginAppQuit,
  continueAppQuit,
  tabNeedsCloseConfirmation,
  unsavedCloseIds,
} from "@/app/close-tab";
import {
  applyTheme,
  loadThemeMode,
  saveThemeMode,
  useResolvedTheme,
  type ThemeMode,
} from "@/app/theme";
import { loadLocale, saveLocale, t, type Locale } from "@/app/i18n";
import { connectDock, syncDockTabs } from "@/app/dock";
import { EditorHandoff, focusEditor } from "@/app/editor-handoff";
import { useAppStore } from "@/app/store";
import {
  adoptDiskBaseline,
  blankDocxTemplate,
  closeFileSession,
  exitApp,
  findOpenSession,
  forgetRecent,
  listRecents,
  listRecoverySnapshots,
  pickOpenFiles,
  pickSavePath,
  registerPaths,
  takeEditorHandoff,
  editorReady,
  getFileMeta,
  takePendingOpenPaths,
  writeBytesToPath,
  type RecentEntryDto,
  type RecoveryListing,
} from "@/services/file-service";
import { formatFromPath } from "@/core/format";
import { fileNameOf } from "@/core/path-label";
import type { OutlineItem } from "@/core/document-engine";
import type { FindController, FindCount } from "@/core/find-controller";
import { encodeMarkdownUtf8 } from "@/core/markdown-encoding";
import {
  markdownExportFilename,
  markdownToExportHtml,
} from "@/core/markdown-export";
import { splitFrontMatter } from "@/core/markdown-front-matter";
import { dropMarkdownTabState } from "@/core/markdown-tab-cache";
import type { MarkdownFormatApi } from "@/features/markdown/markdown-engine";
import { EngineHost } from "./EngineHost";
import { UnsavedCloseDialog } from "./UnsavedCloseDialog";
import { FileServicePanel } from "./FileServicePanel";
import { SettingsDialog } from "./SettingsDialog";
import { CommandPalette, type CommandAction } from "./CommandPalette";
import { DocumentSidebar } from "./DocumentSidebar";
import { FindBar } from "./FindBar";
import { StatusBanner } from "./StatusBanner";
import { DropOverlay } from "./DropOverlay";
import { RecoveryModal } from "./RecoveryModal";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { MarkdownFormatBar } from "./MarkdownFormatBar";

function previewSpikeShell(): boolean {
  const flag = (globalThis as { __YWORLD_SPIKE__?: number }).__YWORLD_SPIKE__;
  return (
    flag === 1 ||
    new URLSearchParams(window.location.search).get("ywSpike") === "1"
  );
}

const SIDEBAR_KEY = "yworld-sidebar";
const FILE_SIDEBAR_KEY = "yworld-file-sidebar";
const FILE_SIDEBAR_WIDTH_KEY = "yworld-file-sidebar-width";
const FILE_SIDEBAR_MIN = 180;
const FILE_SIDEBAR_MAX = 480;
const FILE_SIDEBAR_DEFAULT = 220;
const NARROW_PX = 860;
const WIDE_PX = 940;

function clampFileSidebar(value: number): number {
  return Math.min(
    FILE_SIDEBAR_MAX,
    Math.max(FILE_SIDEBAR_MIN, Math.round(value)),
  );
}

function loadFileSidebarOpen(): boolean {
  try {
    return localStorage.getItem(FILE_SIDEBAR_KEY) !== "closed";
  } catch {
    return true;
  }
}

function loadFileSidebarWidth(): number {
  try {
    const value = Number(localStorage.getItem(FILE_SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(value)) {
      return clampFileSidebar(value);
    }
  } catch {
    /* ignore */
  }
  return FILE_SIDEBAR_DEFAULT;
}

function saveFileSidebarOpen(open: boolean) {
  try {
    localStorage.setItem(FILE_SIDEBAR_KEY, open ? "open" : "closed");
  } catch {
    /* ignore */
  }
}

function loadSidebarPref(): "open" | "closed" | null {
  try {
    const value = localStorage.getItem(SIDEBAR_KEY);
    if (value === "open" || value === "closed") {
      return value;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function sameOutline(a: OutlineItem[], b: OutlineItem[]) {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.title === b[index]?.title &&
        item.level === b[index]?.level &&
        item.target === b[index]?.target,
    )
  );
}

function saveSidebarPref(value: "open" | "closed") {
  try {
    localStorage.setItem(SIDEBAR_KEY, value);
  } catch {
    /* ignore */
  }
}

export function AppShell() {
  const files = useAppStore((s) => s.files);
  const tabs = useAppStore((s) => s.tabs);
  const activeFileId = useAppStore((s) => s.activeFileId);
  const findQuery = useAppStore((s) => s.findQuery);
  const findOpen = useAppStore((s) => s.findOpen);
  const focusMode = useAppStore((s) => s.focusMode);
  const reloadNonce = useAppStore((s) =>
    s.activeFileId ? (s.reloadNonce[s.activeFileId] ?? 0) : 0,
  );
  const addOpened = useAppStore((s) => s.addOpened);
  const setActive = useAppStore((s) => s.setActive);
  const closeTab = useAppStore((s) => s.closeTab);
  const outlineNavigate = useAppStore((s) => s.outlineNavigate);
  const setOutlineNavigate = useAppStore((s) => s.setOutlineNavigate);
  const setFocusMode = useAppStore((s) => s.setFocusMode);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const setFindQuery = useAppStore((s) => s.setFindQuery);
  const collapseBanner = useAppStore((s) => s.collapseBanner);
  const expandBanner = useAppStore((s) => s.expandBanner);
  const setEditGeneration = useAppStore((s) => s.setEditGeneration);
  const setTabDirty = useAppStore((s) => s.setTabDirty);
  const bumpReload = useAppStore((s) => s.bumpReload);

  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const resolvedTheme = useResolvedTheme(themeMode);
  const [recents, setRecents] = useState<RecentEntryDto[]>([]);
  const [recoveryItems, setRecoveryItems] = useState<RecoveryListing[] | null>(
    null,
  );
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);
  const [outlineReady, setOutlineReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [markdownFormat, setMarkdownFormat] =
    useState<MarkdownFormatApi | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [bannerNotes, setBannerNotes] = useState<Record<string, string>>({});
  const [sidebarPref, setSidebarPref] = useState(loadSidebarPref);
  const [fileSidebarOpen, setFileSidebarOpen] = useState(loadFileSidebarOpen);
  const [fileSidebarWidth, setFileSidebarWidth] =
    useState(loadFileSidebarWidth);
  const [narrowHold, setNarrowHold] = useState(
    () => window.innerWidth < NARROW_PX,
  );
  const [pdfPanel, setPdfPanel] = useState<"outline" | "thumbnails">("outline");
  const [findCount, setFindCount] = useState<FindCount | null>(null);
  const [thumbHost, setThumbHost] = useState<HTMLDivElement | null>(null);

  const saveHandlersRef = useRef(new Map<string, () => Promise<boolean>>());
  const [pendingCloseId, setPendingCloseId] = useState<string | null>(null);
  const [closeSaveBusy, setCloseSaveBusy] = useState(false);
  const closeSaveBusyRef = useRef(false);
  const pendingCloseIdRef = useRef<string | null>(null);
  const quittingRef = useRef(false);
  const quitRemainingRef = useRef<string[]>([]);
  const exitStartedRef = useRef(false);
  const requestAppQuitRef = useRef<() => void>(() => {});
  const requestWindowCloseRef = useRef<() => void>(() => {});
  const closeIntentRef = useRef<"quit" | "window">("quit");
  const allowCloseRef = useRef(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [handoff] = useState(() => new EditorHandoff(setLoadingId));
  useEffect(() => useAppStore.subscribe(handoff.checkActive), [handoff]);
  const bytesGetterRef = useRef<(() => Promise<Uint8Array | null>) | null>(
    null,
  );
  const findControllerRef = useRef<FindController | null>(null);
  const markdownExportRef = useRef<
    (() => { serialized: string; displayName: string } | null) | null
  >(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const paletteRestoreRef = useRef<HTMLElement | null>(null);
  const registerFind = useCallback((controller: FindController | null) => {
    findControllerRef.current = controller;
  }, []);
  const reportFindCount = useCallback((count: FindCount | null) => {
    setFindCount((current) => {
      if (current == null && count == null) {
        return current;
      }
      if (
        current &&
        count &&
        current.current === count.current &&
        current.total === count.total
      ) {
        return current;
      }
      return count;
    });
  }, []);
  const reportOutline = useCallback((items: OutlineItem[]) => {
    setOutlineItems((current) =>
      sameOutline(current, items) ? current : items,
    );
    setOutlineReady(true);
  }, []);

  const activeFile = files.find((f) => f.fileId === activeFileId) ?? null;
  const activeTab = tabs.find((tab) => tab.fileId === activeFileId) ?? null;
  const modKey =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
      ? "⌘"
      : "Ctrl";

  const noOutline =
    outlineReady && outlineItems.length === 0 && activeFile?.format !== "pdf";
  const explicitOpen =
    sidebarPref === "open" || (sidebarPref === null && !noOutline);
  const sidebarVisible =
    !focusMode && !narrowHold && explicitOpen && files.length > 0;

  const outlineFileRef = useRef<string | null | undefined>(undefined);
  if (outlineFileRef.current !== activeFileId) {
    outlineFileRef.current = activeFileId;
    setOutlineItems([]);
    setOutlineReady(false);
    setOutlineNavigate(null);
  }

  useEffect(() => {
    setFindCount(null);
    findControllerRef.current = null;
  }, [activeFileId]);

  useEffect(() => {
    const onResize = () => {
      const width = window.innerWidth;
      setNarrowHold((current) => {
        if (width < NARROW_PX) {
          return true;
        }
        if (width > WIDE_PX) {
          return false;
        }
        return current;
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const refreshRecents = useCallback(async () => {
    const list = await listRecents();
    setRecents(list);
  }, []);

  const openPaths = useCallback(
    async (paths: string[]) => {
      const supported = paths.filter(
        (path) => formatFromPath(path) !== "unknown",
      );
      const rejected = paths.filter(
        (path) => formatFromPath(path) === "unknown",
      );
      if (rejected.length) {
        const names = rejected
          .map(fileNameOf)
          .join(locale === "zh-CN" ? "、" : ", ");
        setNotice(`${t(locale, "unsupportedFormat")} ${names}`);
      } else {
        setNotice(null);
      }
      if (!supported.length) {
        return;
      }
      try {
        const opened = await registerPaths(supported, true);
        if (opened.length) addOpened(opened);
      } catch {
        setNotice(t(locale, "openFailed"));
      }
      await refreshRecents();
    },
    [addOpened, locale, refreshRecents],
  );

  const openPicker = useCallback(async () => {
    try {
      const opened = await pickOpenFiles();
      if (opened.length) {
        addOpened(opened);
        await refreshRecents();
      }
    } catch {
      setNotice(t(locale, "openFailed"));
    }
  }, [addOpened, locale, refreshRecents]);

  const createMarkdown = useCallback(async () => {
    const path = await pickSavePath("未命名.md", "md");
    if (!path) {
      return;
    }
    try {
      await writeBytesToPath(path, encodeMarkdownUtf8("# \n"));
      await openPaths([path]);
      setNotice(null);
    } catch {
      setNotice(t(locale, "createFailed"));
    }
  }, [locale, openPaths]);

  const createDocx = useCallback(async () => {
    const path = await pickSavePath("未命名.docx", "docx");
    if (!path) {
      return;
    }
    try {
      const bytes = await blankDocxTemplate();
      await writeBytesToPath(path, bytes);
      await openPaths([path]);
      setNotice(null);
    } catch {
      setNotice(t(locale, "createFailed"));
    }
  }, [locale, openPaths]);

  const dockEnabled = navigator.platform.startsWith("Mac") && !previewSpikeShell();
  const dockIds = useAppStore(
    useShallow((state) => state.tabs.map((tab) => tab.fileId)),
  );
  useEffect(() => {
    if (dockEnabled) void syncDockTabs(dockIds, locale === "en").catch(() => {});
  }, [dockEnabled, dockIds, locale]);

  useEffect(() => {
    if (dockEnabled) return connectDock(createMarkdown);
  }, [dockEnabled, createMarkdown]);

  const registerFormat = useCallback((api: MarkdownFormatApi | null) => {
    setMarkdownFormat(api);
  }, []);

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
    try {
      void getCurrentWindow()
        .onDragDropEvent(async (event) => {
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setDragOver(true);
            return;
          }
          if (event.payload.type === "leave") {
            setDragOver(false);
            return;
          }
          setDragOver(false);
          await openPaths(event.payload.paths);
        })
        .then((fn) => {
          unlisten = fn;
        });
    } catch {
      /* getCurrentWindow throws when Tauri internals are absent */
    }
    return () => {
      unlisten?.();
    };
  }, [openPaths]);

  const openPathsRef = useRef(openPaths);
  openPathsRef.current = openPaths;
  useEffect(() => {
    let stopped = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      // Rust switches from queuing to live events when we take the pending
      // paths. Subscribe first and keep this listener across locale changes.
      const stop = await listen<string>(
        "editor-focus",
        ({ payload }) => void focusEditor(payload).catch(() => {}),
        { target: "main" },
      );
      if (stopped) return stop();
      unlisten = stop;
      if (previewSpikeShell()) {
        try {
          const fileId = await takeEditorHandoff();
          if (fileId) {
            const meta = await getFileMeta(fileId);
            addOpened([meta]);
            await editorReady();
          }
        } catch {
          /* Spike commands exist only in the spike process. */
        }
      }
      const pending = await takePendingOpenPaths();
      if (pending.length) {
        await openPathsRef.current(pending);
      }
      const snapshots = await listRecoverySnapshots();
      if (snapshots.length > 0) {
        setRecoveryItems(snapshots);
      }
      await refreshRecents();
    })();
    return () => {
      stopped = true;
      unlisten?.();
    };
  }, [addOpened, refreshRecents]);

  const finishCloseTab = async (fileId: string) => {
    closeTab(fileId);
    try {
      await closeFileSession(fileId);
    } catch {
      /* session may already be closed */
    }
  };

  const handleCloseTabRef = useRef<(fileId: string) => Promise<void>>(
    async () => {},
  );
  handleCloseTabRef.current = async (fileId: string) => {
    if (pendingCloseIdRef.current) {
      return;
    }
    const tab = useAppStore
      .getState()
      .tabs.find((item) => item.fileId === fileId);
    if (tab && tabNeedsCloseConfirmation(tab)) {
      pendingCloseIdRef.current = fileId;
      setPendingCloseId(fileId);
      setCloseSaveBusy(false);
      return;
    }
    await finishCloseTab(fileId);
  };

  const stopQuit = () => {
    quittingRef.current = false;
    quitRemainingRef.current = [];
  };

  const exitAfterSessions = () => {
    if (exitStartedRef.current) {
      return;
    }
    exitStartedRef.current = true;
    stopQuit();
    void (async () => {
      const ids = useAppStore.getState().tabs.map((tab) => tab.fileId);
      for (const fileId of ids) {
        useAppStore.getState().closeTab(fileId);
        try {
          await closeFileSession(fileId);
        } catch {
          /* session may already be closed */
        }
      }
      try {
        await exitApp();
      } catch {
        exitStartedRef.current = false;
      }
    })();
  };

  const askQuitFile = (fileId: string) => {
    useAppStore.getState().setActive(fileId);
    pendingCloseIdRef.current = fileId;
    setPendingCloseId(fileId);
    setCloseSaveBusy(false);
  };

  const finishCloseIntent = () => {
    if (closeIntentRef.current === "window") {
      if (exitStartedRef.current) {
        return;
      }
      exitStartedRef.current = true;
      stopQuit();
      void (async () => {
        const ids = useAppStore.getState().tabs.map((tab) => tab.fileId);
        for (const fileId of ids) {
          useAppStore.getState().closeTab(fileId);
          try {
            await closeFileSession(fileId);
          } catch {
            /* session may already be closed */
          }
        }
        allowCloseRef.current = true;
        try {
          await getCurrentWindow().destroy();
        } catch {
          exitStartedRef.current = false;
          allowCloseRef.current = false;
        }
      })();
      return;
    }
    exitAfterSessions();
  };

  const advanceQuit = () => {
    const step = continueAppQuit(quitRemainingRef.current, "confirm");
    if (step.kind === "ask") {
      quitRemainingRef.current = step.remaining;
      askQuitFile(step.fileId);
      return;
    }
    if (step.kind === "exit") {
      finishCloseIntent();
    }
  };

  const requestAppQuit = () => {
    closeIntentRef.current = "quit";
    if (quittingRef.current || exitStartedRef.current) {
      return;
    }
    const unsaved = unsavedCloseIds(useAppStore.getState().tabs);
    const current = pendingCloseIdRef.current;
    if (current) {
      quittingRef.current = true;
      quitRemainingRef.current = unsaved.filter((fileId) => fileId !== current);
      return;
    }
    const step = beginAppQuit(unsaved);
    if (step.kind !== "ask") {
      finishCloseIntent();
      return;
    }
    quittingRef.current = true;
    quitRemainingRef.current = step.remaining;
    askQuitFile(step.fileId);
  };
  requestAppQuitRef.current = requestAppQuit;

  const requestWindowClose = () => {
    if (quittingRef.current || exitStartedRef.current) {
      return;
    }
    closeIntentRef.current = "window";
    const unsaved = unsavedCloseIds(useAppStore.getState().tabs);
    const step = beginAppQuit(unsaved);
    if (step.kind !== "ask") {
      finishCloseIntent();
      return;
    }
    quittingRef.current = true;
    quitRemainingRef.current = step.remaining;
    askQuitFile(step.fileId);
  };
  requestWindowCloseRef.current = requestWindowClose;

  const cancelPendingClose = () => {
    if (closeSaveBusyRef.current) {
      return;
    }
    pendingCloseIdRef.current = null;
    setPendingCloseId(null);
    stopQuit();
  };

  const discardPendingClose = () => {
    const fileId = pendingCloseIdRef.current;
    if (!fileId || closeSaveBusyRef.current) {
      return;
    }
    const quitting = quittingRef.current;
    pendingCloseIdRef.current = null;
    setPendingCloseId(null);
    void (async () => {
      await finishCloseTab(fileId);
      if (quitting) {
        advanceQuit();
      }
    })();
  };

  const savePendingClose = () => {
    const fileId = pendingCloseIdRef.current;
    if (!fileId || closeSaveBusyRef.current) {
      return;
    }
    closeSaveBusyRef.current = true;
    setCloseSaveBusy(true);
    void (async () => {
      let saved = false;
      try {
        saved = await (saveHandlersRef.current.get(fileId)?.() ??
          Promise.resolve(false));
      } finally {
        closeSaveBusyRef.current = false;
        setCloseSaveBusy(false);
      }
      const tab = useAppStore
        .getState()
        .tabs.find((item) => item.fileId === fileId);
      if (saved && tab && !tabNeedsCloseConfirmation(tab)) {
        const quitting = quittingRef.current;
        pendingCloseIdRef.current = null;
        setPendingCloseId(null);
        await finishCloseTab(fileId);
        if (quitting) {
          advanceQuit();
        }
      }
    })();
  };

  const noteFor = (fileId: string, message: string) => {
    setBannerNotes((current) => ({ ...current, [fileId]: message }));
  };

  const reloadActive = useCallback(async () => {
    const fileId = useAppStore.getState().activeFileId;
    if (!fileId) {
      return;
    }
    try {
      await adoptDiskBaseline(fileId);
      dropMarkdownTabState(fileId);
      setEditGeneration(fileId, 0);
      bumpReload(fileId);
      setTabDirty(fileId, false);
      noteFor(fileId, "");
    } catch {
      noteFor(fileId, t(locale, "saveFailedBanner"));
    }
  }, [bumpReload, locale, setEditGeneration, setTabDirty]);

  const saveAsActive = useCallback(async () => {
    const state = useAppStore.getState();
    const fileId = state.activeFileId;
    const file = state.files.find((item) => item.fileId === fileId);
    if (!fileId || !file) {
      return;
    }
    const bytes = await bytesGetterRef.current?.();
    if (!bytes) {
      noteFor(fileId, t(locale, "saveAsWriteFailed"));
      return;
    }
    const ext =
      file.format === "docx" ? "docx" : file.format === "pdf" ? "pdf" : "md";
    const path = await pickSavePath(file.displayName, ext);
    if (!path) {
      return;
    }
    const existing = await findOpenSession(path);
    if (existing === fileId) {
      noteFor(fileId, t(locale, "saveAsSameFile"));
      return;
    }
    if (existing) {
      const other = useAppStore
        .getState()
        .tabs.find((tab) => tab.fileId === existing);
      const dirty =
        other &&
        (other.dirty ||
          other.status === "conflict" ||
          other.status === "error");
      if (dirty && !window.confirm(t(locale, "saveAsDirtyConfirm"))) {
        return;
      }
    }
    try {
      await writeBytesToPath(path, bytes);
    } catch {
      noteFor(fileId, t(locale, "saveAsWriteFailed"));
      return;
    }
    if (existing) {
      useAppStore.getState().closeTab(existing);
      try {
        await closeFileSession(existing);
      } catch {
        /* session may already be closed */
      }
    }
    try {
      const opened = await registerPaths([path]);
      if (opened.length === 0) {
        noteFor(fileId, t(locale, "saveAsOpenFailed"));
        return;
      }
      addOpened(opened);
    } catch {
      noteFor(fileId, t(locale, "saveAsOpenFailed"));
      return;
    }
    useAppStore.getState().closeTab(fileId);
    try {
      await closeFileSession(fileId);
    } catch {
      /* session may already be closed */
    }
    await refreshRecents();
  }, [addOpened, locale, refreshRecents]);

  const onThemeChange = (mode: ThemeMode) => {
    setThemeMode(mode);
    saveThemeMode(mode);
    applyTheme(mode);
  };

  const onLocaleChange = (next: Locale) => {
    setLocale(next);
    saveLocale(next);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    requestAnimationFrame(() => settingsButtonRef.current?.focus());
  };

  const closePalette = () => {
    setPaletteOpen(false);
    requestAnimationFrame(() => paletteRestoreRef.current?.focus());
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

  const showOutline = () => {
    setSidebarPref("open");
    saveSidebarPref("open");
    setNarrowHold(false);
    setPdfPanel("outline");
  };

  const commandActions = useMemo((): CommandAction[] => {
    const actions: CommandAction[] = [
      {
        id: "new-md",
        label: t(locale, "newMarkdown"),
        run: () => void createMarkdown(),
      },
      {
        id: "new-docx",
        label: t(locale, "newDocx"),
        run: () => void createDocx(),
      },
      {
        id: "open",
        label: t(locale, "openFile"),
        run: () => void openPicker(),
      },
      {
        id: "save",
        label: t(locale, "save"),
        run: () => {
          const id = useAppStore.getState().activeFileId;
          if (id) {
            void saveHandlersRef.current.get(id)?.();
          }
        },
      },
      {
        id: "find",
        label: t(locale, "find"),
        run: () => setFindOpen(true),
      },
      {
        id: "outline",
        label: sidebarVisible
          ? t(locale, "sidebarHide")
          : t(locale, "sidebarShow"),
        run: () => {
          if (sidebarVisible) {
            setSidebarPref("closed");
            saveSidebarPref("closed");
            return;
          }
          showOutline();
        },
      },
      {
        id: "theme-light",
        label: t(locale, "themeLight"),
        run: () => onThemeChange("light"),
      },
      {
        id: "theme-dark",
        label: t(locale, "themeDark"),
        run: () => onThemeChange("dark"),
      },
      {
        id: "theme-system",
        label: t(locale, "themeSystem"),
        run: () => onThemeChange("system"),
      },
      {
        id: "settings",
        label: t(locale, "settings"),
        run: () => setSettingsOpen(true),
      },
      {
        id: "focus",
        label: focusMode ? t(locale, "focusModeExit") : t(locale, "focusMode"),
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
        run: () => {
          showOutline();
          setPdfPanel("thumbnails");
        },
      });
    }
    if (import.meta.env.DEV) {
      actions.push({
        id: "diagnostics",
        label: t(locale, "fileServiceCommand"),
        run: () => setDiagnosticsOpen(true),
      });
    }
    for (const entry of recents
      .filter((item) => formatFromPath(item.path) !== "unknown")
      .slice(0, 8)) {
      actions.push({
        id: `recent:${entry.path}`,
        label: entry.displayName,
        run: () => void openPaths([entry.path]),
      });
    }
    actions.push(
      {
        id: "soon-ai",
        label: t(locale, "comingSoonAi"),
        disabled: true,
        run: () => {},
      },
      {
        id: "soon-pdf-pages",
        label: t(locale, "comingSoonPdfPages"),
        disabled: true,
        run: () => {},
      },
      {
        id: "soon-shortcuts",
        label: t(locale, "comingSoonShortcuts"),
        disabled: true,
        run: () => {},
      },
    );
    return actions;
  }, [
    activeFile?.format,
    createDocx,
    createMarkdown,
    exportMarkdownFile,
    focusMode,
    locale,
    openPaths,
    openPicker,
    recents,
    setFindOpen,
    setFocusMode,
    sidebarVisible,
  ]);

  useEffect(() => {
    let unlistenQuit: (() => void) | undefined;
    let unlistenHandoff: (() => void) | undefined;
    let cancelledQuit = false;
    let unlistenCancel: (() => void) | undefined;
    const target = { target: "main" };
    if (!previewSpikeShell()) {
      void (async () => {
        const cancel = await listen<string>(
          "editor-handoff-cancelled",
          ({ payload }) => handoff.cancel(payload),
          target,
        );
        if (cancelledQuit) return cancel();
        unlistenCancel = cancel;
        const wake = await listen(
          "editor-handoff",
          () => void handoff.wake(),
          target,
        );
        if (cancelledQuit) return wake();
        unlistenHandoff = wake;
        await handoff.wake();
      })();
    }
    void listen("app-quit-requested", () => {
      requestAppQuitRef.current();
    }).then((fn) => {
      if (cancelledQuit) {
        fn();
        return;
      }
      unlistenQuit = fn;
    });
    return () => {
      cancelledQuit = true;
      unlistenQuit?.();
      unlistenHandoff?.();
      unlistenCancel?.();
    };
  }, [handoff]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        if (allowCloseRef.current) {
          return;
        }
        event.preventDefault();
        requestWindowCloseRef.current();
      })
      .then((fn) => {
        if (cancelled) {
          fn();
          return;
        }
        unlisten = fn;
      })
      .catch(() => {
        /* getCurrentWindow throws when Tauri internals are absent */
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod && event.key === "Escape" && useAppStore.getState().findOpen) {
        event.preventDefault();
        event.stopPropagation();
        setFindOpen(false);
        setFindQuery("");
        return;
      }
      if (!mod) {
        return;
      }
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === "p") {
        event.preventDefault();
        event.stopPropagation();
        paletteRestoreRef.current =
          document.activeElement as HTMLElement | null;
        setPaletteOpen(true);
        return;
      }
      if (event.shiftKey && key === "n") {
        event.preventDefault();
        event.stopPropagation();
        void createDocx();
        return;
      }
      if (event.shiftKey && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        setFocusMode(!useAppStore.getState().focusMode);
        return;
      }
      if (event.shiftKey) {
        return;
      }
      if (key === "k") {
        const target = event.target;
        if (target instanceof Element && target.closest(".markdown-spike")) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        setFileSidebarOpen(true);
        saveFileSidebarOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      } else if (key === "n") {
        event.preventDefault();
        event.stopPropagation();
        void createMarkdown();
      } else if (key === "o") {
        event.preventDefault();
        event.stopPropagation();
        void openPicker();
      } else if (key === "s") {
        event.preventDefault();
        event.stopPropagation();
        const id = useAppStore.getState().activeFileId;
        if (id) {
          void saveHandlersRef.current.get(id)?.();
        }
      } else if (key === "q") {
        event.preventDefault();
        event.stopPropagation();
        requestAppQuitRef.current();
      } else if (key === "w" && useAppStore.getState().activeFileId) {
        event.preventDefault();
        event.stopPropagation();
        const id = useAppStore.getState().activeFileId;
        if (id) {
          void handleCloseTabRef.current(id);
        }
      } else if (key === "f") {
        event.preventDefault();
        event.stopPropagation();
        setFindOpen(true);
        const format = useAppStore
          .getState()
          .files.find(
            (file) => file.fileId === useAppStore.getState().activeFileId,
          )?.format;
        if (format === "docx" || format === "pdf") {
          requestAnimationFrame(() => findInputRef.current?.focus());
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    createDocx,
    createMarkdown,
    openPicker,
    setFindOpen,
    setFindQuery,
    setFocusMode,
  ]);

  const showBanner =
    activeTab != null &&
    (activeTab.status === "conflict" || activeTab.status === "error") &&
    !activeTab.bannerCollapsed;

  const findUnsupported =
    activeFile?.format === "markdown" || activeFile == null;

  useEffect(() => {
    if (!findOpen || findUnsupported) {
      return;
    }
    const frame = requestAnimationFrame(() => findInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [findOpen, findUnsupported]);

  const chromeHidden = focusMode && files.length > 0;

  return (
    <div className={focusMode ? "app-shell app-shell--focus" : "app-shell"}>
      {chromeHidden ? null : (
        <WorkspaceHeader
          locale={locale}
          files={files}
          tabs={tabs}
          activeFileId={activeFileId}
          onActivate={setActive}
          onCloseFile={(fileId) => void handleCloseTabRef.current(fileId)}
          onOpen={() => void openPicker()}
          onNewMarkdown={() => void createMarkdown()}
          onNewDocx={() => void createDocx()}
          onExpandStatus={() => {
            if (activeFileId) {
              expandBanner(activeFileId);
            }
          }}
          fileSidebarOpen={fileSidebarOpen}
          onToggleFileSidebar={() => {
            setFileSidebarOpen((open) => {
              const next = !open;
              saveFileSidebarOpen(next);
              return next;
            });
          }}
          outlineOpen={sidebarVisible}
          onToggleOutline={() => {
            if (sidebarVisible) {
              setSidebarPref("closed");
              saveSidebarPref("closed");
              return;
            }
            showOutline();
          }}
        />
      )}
      <div className="workspace-row">
        {chromeHidden || !fileSidebarOpen ? null : (
          <WorkspaceSidebar
            locale={locale}
            modKey={modKey}
            files={files}
            tabs={tabs}
            activeFileId={activeFileId}
            recents={recents}
            searchRef={searchInputRef}
            settingsRef={settingsButtonRef}
            onActivate={setActive}
            onClose={(fileId) => void handleCloseTabRef.current(fileId)}
            onOpenRecent={(path) => void openPaths([path])}
            onForget={(path) => {
              void forgetRecent(path).then(() => refreshRecents());
            }}
            onSettings={() => setSettingsOpen(true)}
            width={fileSidebarWidth}
            onWidth={(value) => {
              const next = clampFileSidebar(value);
              setFileSidebarWidth(next);
              return next;
            }}
            onWidthCommit={(value) => {
              const next = clampFileSidebar(value);
              setFileSidebarWidth(next);
              try {
                localStorage.setItem(FILE_SIDEBAR_WIDTH_KEY, String(next));
              } catch {
                /* ignore */
              }
            }}
          />
        )}
        <div className="workspace-main">
          {chromeHidden || activeFile?.format !== "markdown" ? null : (
            <MarkdownFormatBar locale={locale} api={markdownFormat} />
          )}
          {showBanner && activeFileId && activeTab ? (
            <StatusBanner
              locale={locale}
              kind={activeTab.status === "conflict" ? "conflict" : "failed"}
              note={bannerNotes[activeFileId] || null}
              onReload={() => void reloadActive()}
              onSaveAs={() => void saveAsActive()}
              onKeep={() => collapseBanner(activeFileId)}
              onRetry={() => {
                if (activeFileId) {
                  void saveHandlersRef.current.get(activeFileId)?.();
                }
              }}
            />
          ) : null}
          <div className="shell-body">
            {sidebarVisible && activeFile ? (
              <DocumentSidebar
                locale={locale}
                format={activeFile.format}
                panel={activeFile.format === "pdf" ? pdfPanel : "outline"}
                onPanel={setPdfPanel}
                items={outlineItems}
                onItemClick={(item) => outlineNavigate?.(item)}
                thumbSlotRef={setThumbHost}
                onCollapse={() => {
                  setSidebarPref("closed");
                  saveSidebarPref("closed");
                }}
              />
            ) : null}
            <main className="shell-main">
              <div
                className={
                  activeFile?.format === "pdf"
                    ? "shell-doc is-pdf-view"
                    : activeFile?.format === "markdown"
                      ? "shell-doc is-markdown-view"
                      : "shell-doc"
                }
              >
                {findOpen ? (
                  <FindBar
                    locale={locale}
                    unsupported={findUnsupported}
                    query={findQuery}
                    count={findUnsupported ? null : findCount}
                    inputRef={findInputRef}
                    onQuery={setFindQuery}
                    onClose={() => {
                      setFindOpen(false);
                      setFindQuery("");
                    }}
                    onNext={() => findControllerRef.current?.next()}
                    onPrevious={() => findControllerRef.current?.previous()}
                  />
                ) : null}
                {files.length === 0 ? (
                  <p className="workspace-empty">
                    {notice ?? t(locale, "noDocument")}
                  </p>
                ) : (
                  files.map((file) => {
                    const isActive = file.fileId === activeFileId;
                    const loading = file.fileId === loadingId;
                    const tab = tabs.find(
                      (item) => item.fileId === file.fileId,
                    );
                    const retain =
                      file.format === "markdown" ||
                      isActive ||
                      Boolean(
                        tab &&
                        (tab.dirty ||
                          tab.status === "conflict" ||
                          tab.status === "error" ||
                          tab.status === "saving"),
                      );
                    if (!retain) {
                      return null;
                    }
                    return (
                      <div
                        key={file.fileId}
                        className="engine-host-pane"
                        hidden={!isActive}
                        inert={loading}
                      >
                        <EngineHost
                          onLoadResult={
                            loading
                              ? (ok) => void handoff.report(file.fileId, ok)
                              : undefined
                          }
                          file={file}
                          isActive={isActive}
                          locale={locale}
                          resolvedTheme={resolvedTheme}
                          reloadNonce={
                            isActive
                              ? reloadNonce
                              : (useAppStore.getState().reloadNonce[
                                  file.fileId
                                ] ?? 0)
                          }
                          findQuery={findQuery}
                          onOutlineChange={isActive ? reportOutline : undefined}
                          onRegisterOutlineNavigator={
                            isActive ? setOutlineNavigate : undefined
                          }
                          onRegisterSaveHandler={(handler) => {
                            if (handler && !loading) {
                              saveHandlersRef.current.set(file.fileId, handler);
                            } else {
                              saveHandlersRef.current.delete(file.fileId);
                            }
                          }}
                          onRegisterMarkdownExport={(getter) => {
                            if (isActive) {
                              markdownExportRef.current = getter;
                            }
                          }}
                          onRegisterBytesGetter={(getter) => {
                            if (isActive) {
                              bytesGetterRef.current = loading ? null : getter;
                            }
                          }}
                          onRegisterFind={isActive ? registerFind : undefined}
                          onFindCount={isActive ? reportFindCount : undefined}
                          showPdfThumbnails={
                            isActive &&
                            file.format === "pdf" &&
                            pdfPanel === "thumbnails" &&
                            sidebarVisible
                          }
                          thumbHost={isActive ? thumbHost : null}
                          onPdfExportCopy={
                            isActive ? handlePdfExportCopy : undefined
                          }
                          onRegisterFormat={
                            isActive && !loading ? registerFormat : undefined
                          }
                        />
                      </div>
                    );
                  })
                )}
                {files.length > 0 && notice ? (
                  <p className="error shell-notice">{notice}</p>
                ) : null}
              </div>
            </main>
          </div>
        </div>
      </div>
      {dragOver ? <DropOverlay locale={locale} /> : null}
      {focusMode && files.length > 0 ? (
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
        onClose={closeSettings}
        modKey={modKey}
      />
      <CommandPalette
        locale={locale}
        open={paletteOpen}
        actions={commandActions}
        onClose={closePalette}
      />
      {diagnosticsOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setDiagnosticsOpen(false)}
        >
          <div
            className="modal"
            role="dialog"
            aria-label={t(locale, "fileServiceCommand")}
            onClick={(event) => event.stopPropagation()}
          >
            <FileServicePanel locale={locale} />
          </div>
        </div>
      ) : null}
      {pendingCloseId ? (
        <UnsavedCloseDialog
          locale={locale}
          displayName={
            files.find((file) => file.fileId === pendingCloseId)?.displayName ??
            ""
          }
          busy={closeSaveBusy}
          onSave={savePendingClose}
          onDiscard={discardPendingClose}
          onCancel={cancelPendingClose}
        />
      ) : null}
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
