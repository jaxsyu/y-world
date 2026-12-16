import type { OpenInput } from "@embedpdf/react/runtime";
import {
  definePlugin,
  DocumentGate,
  useDocument,
  useDocuments,
  Viewer,
} from "@embedpdf/react/runtime";
import {
  commandsPlugin,
  formatShortcut,
  standardCommands,
  useCommand,
} from "@embedpdf/react/commands";
import {
  AnnotationLayer,
  AnnotationMenu,
  annotationPlugin,
  useAnnotation,
  useAnnotationState,
  useCommentThread,
  useComments,
} from "@embedpdf/react/annotation";
import { historyPlugin } from "@embedpdf/react/history";
import { RenderLayer, renderPlugin } from "@embedpdf/react/render";
import { Stage, stagePlugin } from "@embedpdf/react/stage";
import {
  SelectionClipboard,
  SelectionLayer,
  selectionPlugin,
} from "@embedpdf/react/selection";
import {
  SearchLayer,
  searchPlugin,
  useSearch,
  useSearchState,
} from "@embedpdf/react/search";
import {
  interactionPlugin,
  useInteraction,
  useInteractionState,
} from "@embedpdf/react/interaction";
import {
  outlinePlugin,
  useOutline,
  useOutlineState,
} from "@embedpdf/react/outline";
import { localEngine } from "@embedpdf/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PdfSave } from "@/components/pdf-save";
import { useAppStore } from "@/app/store";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";
import type { FindController, FindCount } from "@/core/find-controller";
import { createPortal } from "react-dom";
import { pdfHistoryShortcut } from "./pdf-history";
import { PdfExportButton } from "./pdf-export-button";
import { PdfExportCopyButton, PdfPrintButton } from "./pdf-actions";
import { PdfThumbnails } from "./pdf-thumbnails";
import {
  IconExport,
  IconFind,
  IconHighlight,
  IconInk,
  IconNote,
  IconPrint,
  IconSave,
  IconSelect,
  IconText,
  IconUnderline,
  IconZoomIn,
  IconZoomOut,
} from "./pdf-icons";

const engine = localEngine();
const plugins = [
  commandsPlugin({ commands: [...standardCommands] }),
  stagePlugin({
    padding: { top: 28, right: 36, bottom: 40, left: 36 },
  }),
  renderPlugin(),
  interactionPlugin(),
  selectionPlugin(),
  searchPlugin(),
  historyPlugin(),
  annotationPlugin({
    tools: [
      {
        id: "ink",
        enables: ["annotation-draw"],
        // Each pen-up is one undoable change. Keep drawing even when the
        // next stroke starts on the previous one.
        ink: { groupStrokesMs: 0 },
        afterCreate: { select: false, tool: "stay" },
      },
    ],
  }),
  outlinePlugin(),
];

interface PdfSpikeProps {
  onLoadResult?: (ready: boolean) => void;
  file: OpenedFile;
  bytes: Uint8Array;
  locale: Locale;
  findQuery?: string;
  isActive?: boolean;
  onRegisterFind?: (controller: FindController | null) => void;
  onFindCount?: (count: FindCount | null) => void;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  pdfSave: PdfSave;
  onExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
  showThumbnails?: boolean;
  thumbHost?: HTMLElement | null;
}

function DocumentResult({
  report,
  ready,
}: {
  report: (ok: boolean) => void;
  ready: boolean;
}) {
  useEffect(() => report(ready), [report, ready]);
  return null;
}

export function PdfSpike({
  onLoadResult,
  file,
  bytes,
  locale,
  findQuery = "",
  isActive = true,
  onRegisterFind,
  onFindCount,
  onOutlineChange,
  onRegisterOutlineNavigator,
  pdfSave,
  onExportCopy,
  showThumbnails = false,
  thumbHost = null,
}: PdfSpikeProps) {
  const failed = onLoadResult
    ? () => <DocumentResult report={onLoadResult} ready={false} />
    : undefined;
  // Observe confirmed operations, not individual annotation events. A single
  // change can update multiple annotations, and restore emits no create event.
  const viewerPlugins = useMemo(
    () => [
      ...plugins,
      definePlugin({
        id: "pdf-save-point",
        scope: "document",
        create(ctx) {
          return {
            api: {},
            connect() {
              ctx.listen(ctx.changes.onSettled, (event) => {
                if (event.status !== "applied") return;
                const { change, result } = event;
                const partial = result.items.some(
                  (item) =>
                    item.type === "skipped" ||
                    ("skipped" in item && !!item.skipped?.length),
                );
                pdfSave.edited(change.opId, partial ? null : change.undoOf);
              });
            },
          };
        },
      }),
    ],
    [pdfSave],
  );
  const initialDocuments = useMemo(
    () => [
      {
        source: async (): Promise<OpenInput> => ({
          kind: "bytes" as const,
          id: file.fileId,
          bytes,
        }),
      },
    ],
    [file.fileId, bytes],
  );

  return (
    <div className="pdf-spike">
      <Viewer
        key={file.fileId}
        engine={engine}
        plugins={viewerPlugins}
        identity={{ userId: "yworld", displayName: "Yworld" }}
        page={{
          background: "#ffffff",
          shadow:
            "0 1px 2px rgb(28 25 23 / 0.16), 0 12px 28px rgb(28 25 23 / 0.14)",
        }}
        initialDocuments={initialDocuments}
      >
        <div className="pdf-stage-wrap">
          <DocumentGate
            error={failed}
            locked={failed}
            fallback={<p className="pdf-loading">{t(locale, "pdfLoading")}</p>}
          >
            {onLoadResult && <DocumentResult report={onLoadResult} ready />}
            <PdfDocumentUi
              locale={locale}
              findQuery={findQuery}
              isActive={isActive}
              onRegisterFind={onRegisterFind}
              onFindCount={onFindCount}
              onOutlineChange={onOutlineChange}
              onRegisterOutlineNavigator={onRegisterOutlineNavigator}
              pdfSave={pdfSave}
              onExportCopy={onExportCopy}
              showThumbnails={showThumbnails}
              thumbHost={thumbHost}
            />
          </DocumentGate>
        </div>
      </Viewer>
    </div>
  );
}

function PdfNoteCommentCard({ locale }: { locale: Locale }) {
  const comments = useComments();
  const { selected } = useAnnotationState();
  const selectedOne = selected.length === 1 ? (selected[0]?.ref ?? null) : null;
  const thread = useCommentThread(selectedOne);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    setDraft(thread?.root.contents ?? "");
  }, [thread?.root.contents, selectedOne]);

  if (!selectedOne) {
    return null;
  }

  const canEdit = comments.canSetText(selectedOne);

  return (
    <AnnotationMenu placement="right">
      <div className="pdf-note-card">
        {thread?.root.contents ? (
          <p className="pdf-note-existing">{thread.root.contents}</p>
        ) : null}
        {canEdit ? (
          <form
            className="pdf-note-form"
            onSubmit={(event) => {
              event.preventDefault();
              const next = draft.trim();
              if (!next) {
                return;
              }
              void comments.setText(selectedOne, next);
            }}
          >
            <input
              type="text"
              value={draft}
              placeholder={t(locale, "pdfNotePlaceholder")}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit">{t(locale, "pdfNoteSave")}</button>
          </form>
        ) : (
          <p className="muted">{t(locale, "pdfNoteReadonly")}</p>
        )}
      </div>
    </AnnotationMenu>
  );
}

function PdfDocumentUi({
  locale,
  findQuery,
  isActive = true,
  onRegisterFind,
  onFindCount,
  onOutlineChange,
  onRegisterOutlineNavigator,
  pdfSave,
  onExportCopy,
  showThumbnails = false,
  thumbHost = null,
}: {
  locale: Locale;
  findQuery: string;
  isActive?: boolean;
  onRegisterFind?: (controller: FindController | null) => void;
  onFindCount?: (count: FindCount | null) => void;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  pdfSave: PdfSave;
  onExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
  showThumbnails?: boolean;
  thumbHost?: HTMLElement | null;
}) {
  const documents = useDocuments();
  const annotation = useAnnotation();
  const id = useDocument((doc) => doc.id);
  useEffect(
    () =>
      pdfSave.connect({
        download: () => documents.download(id, { mode: "incremental" }),
        async finishText() {
          if (annotation.text.getEditing()) await annotation.text.end();
        },
      }),
    [annotation, documents, id, pdfSave],
  );
  const search = useSearch();
  const searchSummary = useSearchState(
    (state) => `${state.status}:${state.hitCount}:${state.activeHitIndex}`,
  );
  const interaction = useInteraction();
  const { activeToolId } = useInteractionState();
  const outline = useOutline();
  const undo = useCommand("history:undo");
  const redo = useCommand("history:redo");
  useEffect(() => {
    if (!isActive) return;
    function onKeyDown(event: KeyboardEvent) {
      const action = pdfHistoryShortcut(event);
      if (!action) return;
      const command = action === "undo" ? undo : redo;
      if (!command.enabled) return;
      event.preventDefault();
      void command.run();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, undo, redo]);
  const zoomIn = useCommand("zoom:in");
  const zoomOut = useCommand("zoom:out");
  const printDocument = useCommand("document:print");
  const outlineRows = useOutlineState((s) => s.rows);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const toolBarRef = useRef<HTMLDivElement>(null);
  const [compactTools, setCompactTools] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const outlineRowsRef = useRef(outlineRows);
  const outlineExpandedRef = useRef(false);
  const outlineRef = useRef(outline);
  const onOutlineChangeRef = useRef(onOutlineChange);
  const onRegisterFindRef = useRef(onRegisterFind);
  const onRegisterOutlineNavigatorRef = useRef(onRegisterOutlineNavigator);
  const searchRef = useRef(search);
  outlineRowsRef.current = outlineRows;
  outlineRef.current = outline;
  onOutlineChangeRef.current = onOutlineChange;
  onRegisterFindRef.current = onRegisterFind;
  onRegisterOutlineNavigatorRef.current = onRegisterOutlineNavigator;
  searchRef.current = search;

  useEffect(() => {
    const bar = toolBarRef.current;
    if (!bar) {
      return;
    }
    const measure = () => setCompactTools(bar.clientWidth < 640);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    if (!findQuery.trim()) {
      void searchRef.current.clear();
      onFindCount?.(null);
      return;
    }
    void searchRef.current.search({ text: findQuery });
  }, [findQuery, isActive, onFindCount]);

  useEffect(() => {
    if (!isActive || !findQuery.trim()) {
      return;
    }
    const [status, hitCount, activeHitIndex] = searchSummary.split(":");
    const total = Number(hitCount);
    const index = Number(activeHitIndex);
    if (status === "searching" && total === 0) {
      onFindCount?.(null);
      return;
    }
    onFindCount?.({
      current: index >= 0 ? index + 1 : 0,
      total,
    });
  }, [findQuery, isActive, onFindCount, searchSummary]);

  useEffect(() => {
    if (!isActive) {
      onRegisterFindRef.current?.(null);
      return;
    }
    onRegisterFindRef.current?.({
      next: () => {
        searchRef.current.nextHit();
      },
      previous: () => {
        searchRef.current.previousHit();
      },
    });
    return () => onRegisterFindRef.current?.(null);
  }, [isActive]);

  useEffect(() => {
    if (!isActive || outlineExpandedRef.current) {
      return;
    }
    if (outlineRows.some((row) => row.hasChildren && !row.expanded)) {
      outlineExpandedRef.current = true;
      outlineRef.current.expandAll();
    }
  }, [isActive, outlineRows]);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    onOutlineChangeRef.current?.(
      outlineRows.map((row, index) => ({
        title: row.item.title,
        level: row.depth + 1,
        target: String(index),
      })),
    );
  }, [isActive, outlineRows]);

  useEffect(() => {
    if (!isActive) {
      onRegisterOutlineNavigatorRef.current?.(null);
      return;
    }
    onRegisterOutlineNavigatorRef.current?.((item) => {
      const index = Number(item.target);
      const row = outlineRowsRef.current[index];
      if (row) {
        outlineRef.current.activate(row.item.ref);
      }
    });
    return () => onRegisterOutlineNavigatorRef.current?.(null);
  }, [isActive]);

  const historyButtons = (
    [
      ["pdfUndo", undo],
      ["pdfRedo", redo],
    ] as const
  ).map(([label, command]) => (
    <button
      key={label}
      type="button"
      className={compactTools ? undefined : "pdf-tool"}
      aria-label={t(locale, label)}
      title={t(locale, label) + " " + formatShortcut(command.shortcuts[0])}
      disabled={!command.enabled}
      onClick={() => {
        setMoreOpen(false);
        void command.run();
      }}
    >
      {compactTools ? (
        t(locale, label)
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            transform={
              label === "pdfRedo" ? "translate(16 0) scale(-1 1)" : undefined
            }
            d="M6 2 2 6l4 4M2 6h8a4 4 0 0 1 0 8H6"
            fill="none"
            stroke="currentColor"
          />
        </svg>
      )}
    </button>
  ));

  return (
    <>
      <div className="pdf-toolbar" ref={toolBarRef}>
        <div className="pdf-tool-group">
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "find")}
            title={t(locale, "find")}
            onClick={() => setFindOpen(true)}
          >
            <IconFind />
          </button>
          <PdfExportButton
            onSave={pdfSave.save}
            label={t(locale, "pdfSaveIncremental")}
            icon={<IconSave />}
          />
          {!compactTools && onExportCopy ? (
            <PdfExportCopyButton
              label={t(locale, "exportPdfCopy")}
              onBytes={onExportCopy}
              icon={<IconExport />}
            />
          ) : null}
          {!compactTools ? (
            <PdfPrintButton
              label={t(locale, "printPdf")}
              disabled={!printDocument.enabled}
              onPrint={() => void printDocument.run()}
              icon={<IconPrint />}
            />
          ) : null}
        </div>
        <span className="pdf-tool-sep" />
        <div className="pdf-tool-group">
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolSelect")}
            title={t(locale, "pdfToolSelect")}
            aria-pressed={activeToolId === "pointer"}
            onClick={() => interaction.activateTool("pointer")}
          >
            <IconSelect />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolHighlight")}
            title={t(locale, "pdfToolHighlight")}
            aria-pressed={activeToolId === "highlight"}
            onClick={() => interaction.activateTool("highlight")}
          >
            <IconHighlight />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolUnderline")}
            title={t(locale, "pdfToolUnderline")}
            aria-pressed={activeToolId === "underline"}
            onClick={() => interaction.activateTool("underline")}
          >
            <IconUnderline />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolNote")}
            title={t(locale, "pdfAnnotHint")}
            aria-pressed={activeToolId === "note"}
            onClick={() => interaction.activateTool("note")}
          >
            <IconNote />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolFreeText")}
            title={t(locale, "pdfToolFreeText")}
            aria-pressed={activeToolId === "free-text"}
            onClick={() => interaction.activateTool("free-text")}
          >
            <IconText />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfToolInk")}
            title={t(locale, "pdfToolInk")}
            aria-pressed={activeToolId === "ink"}
            onClick={() => interaction.activateTool("ink")}
          >
            <IconInk />
          </button>
        </div>
        <span className="pdf-tool-sep" />
        <div className="pdf-tool-group">
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfZoomOut")}
            title={t(locale, "pdfZoomOut")}
            disabled={!zoomOut.enabled}
            onClick={() => void zoomOut.run()}
          >
            <IconZoomOut />
          </button>
          <button
            type="button"
            className="pdf-tool"
            aria-label={t(locale, "pdfZoomIn")}
            title={t(locale, "pdfZoomIn")}
            disabled={!zoomIn.enabled}
            onClick={() => void zoomIn.run()}
          >
            <IconZoomIn />
          </button>
        </div>
        {!compactTools && (
          <div className="pdf-tool-group">{historyButtons}</div>
        )}
        {compactTools ? (
          <div className="pdf-more">
            <button
              type="button"
              className="pdf-more-button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
            >
              {t(locale, "pdfMore")}
            </button>
            {moreOpen ? (
              <div className="pdf-more-menu" role="menu">
                {historyButtons}
                {onExportCopy ? (
                  <PdfExportCopyButton
                    label={t(locale, "exportPdfCopy")}
                    onBytes={onExportCopy}
                  />
                ) : null}
                <PdfPrintButton
                  label={t(locale, "printPdf")}
                  disabled={!printDocument.enabled}
                  onPrint={() => void printDocument.run()}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <SelectionClipboard />
      {showThumbnails && thumbHost
        ? createPortal(<PdfThumbnails locale={locale} />, thumbHost)
        : null}
      <Stage
        style={{ flex: "1 1 auto", minHeight: 0 }}
        overlay={<PdfNoteCommentCard locale={locale} />}
      >
        {() => (
          <>
            <RenderLayer />
            <SelectionLayer />
            <SearchLayer />
            <AnnotationLayer />
          </>
        )}
      </Stage>
    </>
  );
}
