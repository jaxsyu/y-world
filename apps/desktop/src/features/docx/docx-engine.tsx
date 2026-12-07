import { SuperDoc } from "superdoc";
import "superdoc/style.css";
import { applyDocumentFontAliases } from "./docx-font-aliases";
import { patchDocxEastAsiaThemeFonts } from "./docx-eastasia-theme-patch";
import { yworldDocxFonts } from "./docx-fonts";
import "./docx-superdoc-layout.css";
import { useEffect, useRef } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";
import { docxBlobToUint8Array } from "./blob-from-export";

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
  onOutlineRef.current = onOutlineChange;
  onDirtyRef.current = onDirty;
  onRegisterExportRef.current = onRegisterExport;
  onRegisterOutlineNavigatorRef.current = onRegisterOutlineNavigator;

  useEffect(() => {
    const container = containerRef.current;
    const toolbar = toolbarRef.current;
    if (!container || !toolbar) {
      return;
    }

    let cancelled = false;
    let instance: SuperDoc | null = null;
    readyRef.current = false;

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
        await applyDocumentFontAliases(instance);
        const api = instance.getDocumentApi();
        if (!api || !onOutlineRef.current) {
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
          if (
            !cancelled &&
            bookmarks.items.length > 0 &&
            onOutlineRef.current
          ) {
            onOutlineRef.current(
              bookmarks.items.map((entry) => ({
                title: entry.name,
                level: 1,
              })),
            );
          }
          return;
        }
        onOutlineRef.current(items);
      };

      instance.on("ready", () => {
        void onReady();
        onRegisterOutlineNavigatorRef.current?.((item) => {
          const id = item.target;
          if (!id || !instanceRef.current) {
            return;
          }
          void instanceRef.current.scrollToElement(id);
        });
      });
    });

    return () => {
      cancelled = true;
      readyRef.current = false;
      cancelAnimationFrame(frame);
      onRegisterExportRef.current?.(null);
      instance?.destroy();
      instance = null;
      instanceRef.current = null;
      onRegisterOutlineNavigatorRef.current?.(null);
      container.replaceChildren();
      toolbar.replaceChildren();
    };
  }, [file.fileId, bytes, readOnly]);

  useEffect(() => {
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
        search.next();
      } catch {
        /* search before layout settle — ignore */
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [findQuery]);

  const hintKey: import("@/app/i18n").MessageKey = readOnly
    ? shouldForceReadOnlyHint(file.displayName)
      ? "docxUnsupportedReadonlyHint"
      : "docxReadonlyHint"
    : "docxEditingHint";

  return (
    <div className="docx-spike">
      <p className="muted">{t(locale, hintKey)}</p>
      <div ref={toolbarRef} className="docx-toolbar" />
      <div ref={containerRef} className="docx-host" />
    </div>
  );
}

function shouldForceReadOnlyHint(displayName: string): boolean {
  const base = displayName.split(/[/\\]/).pop()?.toLowerCase() ?? "";
  return base === "docx-unsupported-hint.docx";
}