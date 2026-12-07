import { SuperDoc } from "superdoc";
import "superdoc/style.css";
import { applyDocumentFontAliases } from "./docx-font-aliases";
import { patchDocxEastAsiaThemeFonts } from "./docx-eastasia-theme-patch";
import { yworldDocxFonts } from "./docx-fonts";
import "./docx-superdoc-layout.css";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";
import type { FindController, FindCount } from "@/core/find-controller";
import { docxBlobToUint8Array } from "./blob-from-export";

function findOutlineTarget(host: HTMLElement, title: string): Element | null {
  const wanted = title.replace(/\s+/g, " ").trim();
  if (!wanted) {
    return null;
  }
  const nodes = host.querySelectorAll(
    ".superdoc-fragment, .ts-para, .superdoc-line, h1, h2, h3, h4, h5, h6",
  );
  for (const node of nodes) {
    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text !== wanted) {
      continue;
    }
    const nested = Array.from(node.children).some(
      (child) => (child.textContent ?? "").replace(/\s+/g, " ").trim() === wanted,
    );
    if (!nested) {
      return node;
    }
  }
  for (const node of nodes) {
    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text.startsWith(wanted) && text.length <= wanted.length + 4) {
      return node;
    }
  }
  return null;
}

export interface DocxEngineHandle {
  exportDocx: () => Promise<Uint8Array>;
  isReady: () => boolean;
}

interface DocxSpikeProps {
  file: OpenedFile;
  bytes: Uint8Array;
  locale: Locale;
  readOnly?: boolean;
  findQuery?: string;
  isActive?: boolean;
  onRegisterFind?: (controller: FindController | null) => void;
  onFindCount?: (count: FindCount | null) => void;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onRegisterExport?: (handle: DocxEngineHandle | null) => void;
  /** Fired on real document edits (not selection / arrow keys). */
  onDirty?: () => void;
}

export function DocxSpike({
  file,
  bytes,
  locale,
  readOnly = true,
  findQuery = "",
  isActive = true,
  onRegisterFind,
  onFindCount,
  onOutlineChange,
  onRegisterOutlineNavigator,
  onRegisterExport,
  onDirty,
}: DocxSpikeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDoc | null>(null);
  const readyRef = useRef(false);
  const exportInFlightRef = useRef(false);
  const onOutlineRef = useRef(onOutlineChange);
  const onDirtyRef = useRef(onDirty);
  const onRegisterExportRef = useRef(onRegisterExport);
  const onRegisterOutlineNavigatorRef = useRef(onRegisterOutlineNavigator);
  const onRegisterFindRef = useRef(onRegisterFind);
  const onFindCountRef = useRef(onFindCount);
  const lastOutlineRef = useRef<OutlineItem[] | null>(null);
  const [editorReady, setEditorReady] = useState(false);
  const [readonlyBarOpen, setReadonlyBarOpen] = useState(true);
  const isActiveRef = useRef(isActive);
  onOutlineRef.current = onOutlineChange;
  isActiveRef.current = isActive;
  onDirtyRef.current = onDirty;
  onRegisterExportRef.current = onRegisterExport;
  onRegisterOutlineNavigatorRef.current = onRegisterOutlineNavigator;
  onRegisterFindRef.current = onRegisterFind;
  onFindCountRef.current = onFindCount;

  useEffect(() => {
    const container = containerRef.current;
    const toolbar = toolbarRef.current;
    if (!container || !toolbar) {
      return;
    }

    let cancelled = false;
    let instance: SuperDoc | null = null;
    let unobserve: (() => void) | undefined;
    readyRef.current = false;
    setEditorReady(false);
    lastOutlineRef.current = null;

    const publishOutline = (items: OutlineItem[]) => {
      lastOutlineRef.current = items;
      if (isActiveRef.current) {
        onOutlineRef.current?.(items);
      }
    };

    const frame = requestAnimationFrame(() => {
      if (cancelled) {
        return;
      }
      container.replaceChildren();
      toolbar.replaceChildren();

      const patchedBytes = patchDocxEastAsiaThemeFonts(bytes);
      const blob = new Blob([new Uint8Array(patchedBytes)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      instance = new SuperDoc({
        selector: container,
        document: blob,
        documentMode: readOnly ? "viewing" : "editing",
        viewOptions: { layout: "print" },
        zoom: { mode: "manual", initial: 100 },
        layoutEngineOptions: { flowMode: "paginated" },
        user: { name: "Yworld", email: "app@yworld.local" },
        ui: {
          // Built-in find/replace (toolbar magnifier + Cmd/Ctrl+F); off by default in SuperDoc.
          search: true,
          toolbar: {
            container: toolbar,
            // Use window width for breakpoints (sidebar narrows the host, not the window).
            responsiveTo: "viewport",
            // Keep search + document-mode visible; scroll horizontally when needed.
            overflow: "visible",
            excludeItems: [
              "measurement-unit",
              "comments-layout",
              "formatting-marks",
              "table-of-contents",
              "watermark",
              "page-number",
              "ai",
            ],
          },
        },
        modules: {
          comments: {},
          surfaces: {
            floating: { width: 320, maxHeight: 360 },
          },
        },
        fonts: yworldDocxFonts,
        onFontsChanged: () => {
          if (instance) {
            void applyDocumentFontAliases(instance);
          }
        },
        onEditorUpdate: () => {
          if (!readOnly) {
            onDirtyRef.current?.();
          }
        },
        onException: (payload) => {
          const code =
            "code" in payload && typeof payload.code === "string"
              ? payload.code
              : "";
          if (code === "edit-rejected") {
            return;
          }
          const error = "error" in payload ? payload.error : null;
          const message =
            error instanceof Error ? error.message : String(error ?? "");
          if (message.includes("disposed")) {
            return;
          }
        },
      });
      instanceRef.current = instance;

      onRegisterExportRef.current?.({
        isReady: () => readyRef.current && instanceRef.current !== null,
        exportDocx: async () => {
          if (exportInFlightRef.current) {
            throw new Error("docx_export_in_flight");
          }
          const active = instanceRef.current;
          if (!active || !readyRef.current) {
            throw new Error("docx_not_ready");
          }
          exportInFlightRef.current = true;
          try {
            if (typeof active.save === "function") {
              await active.save();
            }
            const blobOut = await active.export({
              triggerDownload: false,
              commentsType: "clean",
            });
            return docxBlobToUint8Array(blobOut);
          } finally {
            exportInFlightRef.current = false;
          }
        },
      });

      const onReady = async () => {
        if (cancelled || !instance) {
          return;
        }
        readyRef.current = true;
        const search = instance.ui?.search;
        if (search) {
          unobserve = search.observe((snapshot) => {
            if (!snapshot.query) {
              onFindCountRef.current?.(null);
              return;
            }
            onFindCountRef.current?.({
              current: snapshot.activeIndex >= 0 ? snapshot.activeIndex + 1 : 0,
              total: snapshot.total,
            });
          });
          onRegisterFindRef.current?.({
            next: () => {
              search.next();
            },
            previous: () => {
              search.previous();
            },
          });
        }
        await applyDocumentFontAliases(instance);
        const api = instance.getDocumentApi();
        if (!api) {
          return;
        }
        const info = await Promise.resolve(api.info({}));
        const items: OutlineItem[] = info.outline.map((entry) => ({
          title: entry.text,
          level: entry.level,
          target: entry.nodeId,
        }));
        if (items.length === 0 && api.bookmarks) {
          const bookmarks = await Promise.resolve(api.bookmarks.list());
          if (cancelled) {
            return;
          }
          if (bookmarks.items.length > 0) {
            publishOutline(
              bookmarks.items.map((entry) => ({
                title: entry.name,
                level: 1,
              })),
            );
            return;
          }
        }
        if (!cancelled) {
          publishOutline(items);
        }
      };

      instance.on("ready", () => {
        void onReady();
        readyRef.current = true;
        setEditorReady(true);
      });
    });

    return () => {
      cancelled = true;
      readyRef.current = false;
      cancelAnimationFrame(frame);
      unobserve?.();
      onRegisterFindRef.current?.(null);
      onRegisterExportRef.current?.(null);
      instance?.destroy();
      instance = null;
      instanceRef.current = null;
      onRegisterOutlineNavigatorRef.current?.(null);
      container.replaceChildren();
      toolbar.replaceChildren();
    };
  }, [bytes, file.fileId, readOnly]);

  useEffect(() => {
    if (!isActive || lastOutlineRef.current == null) {
      return;
    }
    onOutlineRef.current?.(lastOutlineRef.current);
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !editorReady) {
      return;
    }
    onRegisterOutlineNavigatorRef.current?.((item) => {
      const host = containerRef.current;
      const active = instanceRef.current;
      if (!host || !active) {
        return;
      }
      if (item.target) {
        void active.scrollToElement(item.target);
      }
      findOutlineTarget(host, item.title)?.scrollIntoView({ block: "start" });
    });
    return () => onRegisterOutlineNavigatorRef.current?.(null);
  }, [editorReady, isActive]);

  useEffect(() => {
    if (!isActive || !readyRef.current) {
      return;
    }
    const search = instanceRef.current?.ui?.search;
    if (!search) {
      return;
    }
    onRegisterFindRef.current?.({
      next: () => {
        search.next();
      },
      previous: () => {
        search.previous();
      },
    });
    return () => onRegisterFindRef.current?.(null);
  }, [isActive]);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    const query = findQuery.trim();
    const timer = window.setTimeout(() => {
      const instance = instanceRef.current;
      if (!instance || !readyRef.current) {
        return;
      }
      const search = instance.ui?.search;
      if (!search) {
        return;
      }
      try {
        if (!query) {
          search.clear();
          return;
        }
        search.find(query);
      } catch {
        /* search before layout settle — ignore */
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [findQuery, isActive]);

  useEffect(() => {
    setReadonlyBarOpen(true);
  }, [file.fileId]);

  const forcedReadOnly = readOnly && shouldForceReadOnlyHint(file.displayName);

  return (
    <div className="docx-spike">
      {forcedReadOnly && readonlyBarOpen ? (
        <div className="docx-readonly-bar">
          <p>{t(locale, "docxReadonlyBar")}</p>
          <button type="button" onClick={() => setReadonlyBarOpen(false)}>
            {t(locale, "dismiss")}
          </button>
        </div>
      ) : null}
      <div className="docx-toolbar-row">
        <div ref={toolbarRef} className="docx-toolbar" />
        <span className="docx-mode-mark">
          {readOnly ? t(locale, "docxReadonlyMark") : t(locale, "docxEditable")}
        </span>
      </div>
      <div ref={containerRef} className="docx-host" />
    </div>
  );
}

function shouldForceReadOnlyHint(displayName: string): boolean {
  const base = displayName.split(/[/\\]/).pop()?.toLowerCase() ?? "";
  return base === "docx-unsupported-hint.docx";
}