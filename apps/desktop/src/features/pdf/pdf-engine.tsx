import type { OpenInput } from "@embedpdf/react/runtime";
import { DocumentGate, Viewer } from "@embedpdf/react/runtime";
import { commandsPlugin, standardCommands, useCommand } from "@embedpdf/react/commands";
import {
  AnnotationLayer,
  AnnotationMenu,
  annotationPlugin,
  useAnnotationState,
  useCommentThread,
  useComments,
} from "@embedpdf/react/annotation";
import { RenderLayer, renderPlugin } from "@embedpdf/react/render";
import { Stage, stagePlugin } from "@embedpdf/react/stage";
import {
  SelectionClipboard,
  SelectionLayer,
  selectionPlugin,
} from "@embedpdf/react/selection";
import { SearchLayer, searchPlugin, useSearch } from "@embedpdf/react/search";
import {
  interactionPlugin,
  useInteraction,
  useInteractionState,
} from "@embedpdf/react/interaction";
import { outlinePlugin, useOutline, useOutlineState } from "@embedpdf/react/outline";
import { localEngine } from "@embedpdf/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";
import { PdfExportButton } from "./pdf-export-button";
import { PdfExportCopyButton, PdfPrintButton } from "./pdf-actions";
import { PdfThumbnails } from "./pdf-thumbnails";

const engine = localEngine();
const plugins = [
  commandsPlugin({ commands: [...standardCommands] }),
  stagePlugin(),
  renderPlugin(),
  interactionPlugin(),
  selectionPlugin(),
  searchPlugin(),
  annotationPlugin(),
  outlinePlugin(),
];

interface PdfSpikeProps {
  file: OpenedFile;
  bytes: Uint8Array;
  locale: Locale;
  findQuery?: string;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onSaveIncremental?: (bytes: Uint8Array) => void;
  onExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
  showThumbnails?: boolean;
}

export function PdfSpike({
  file,
  bytes,
  locale,
  findQuery = "",
  onOutlineChange,
  onRegisterOutlineNavigator,
  onSaveIncremental,
  onExportCopy,
  showThumbnails = false,
}: PdfSpikeProps) {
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
        plugins={plugins}
        identity={{ userId: "yworld", displayName: "Yworld" }}
        initialDocuments={initialDocuments}
      >
        <div className="pdf-stage-wrap">
          <DocumentGate fallback={<p className="pdf-loading">{t(locale, "pdfLoading")}</p>}>
            <PdfDocumentUi
              locale={locale}
              findQuery={findQuery}
              onOutlineChange={onOutlineChange}
              onRegisterOutlineNavigator={onRegisterOutlineNavigator}
              onSaveIncremental={onSaveIncremental}
              onExportCopy={onExportCopy}
              showThumbnails={showThumbnails}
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
  const selectedOne =
    selected.length === 1 ? (selected[0]?.ref ?? null) : null;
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
  onOutlineChange,
  onRegisterOutlineNavigator,
  onSaveIncremental,
  onExportCopy,
  showThumbnails = false,
}: {
  locale: Locale;
  findQuery: string;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onSaveIncremental?: (bytes: Uint8Array) => void;
  onExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
  showThumbnails?: boolean;
}) {
  const search = useSearch();
  const interaction = useInteraction();
  const { activeToolId } = useInteractionState();
  const outline = useOutline();
  const zoomIn = useCommand("zoom:in");
  const zoomOut = useCommand("zoom:out");
  const printDocument = useCommand("document:print");
  const outlineRows = useOutlineState((s) => s.rows);
  const outlineRowsRef = useRef(outlineRows);
  outlineRowsRef.current = outlineRows;

  useEffect(() => {
    if (!findQuery.trim()) {
      void search.clear();
      return;
    }
    void search.search({ text: findQuery });
  }, [findQuery, search]);

  useEffect(() => {
    onOutlineChange?.(
      outlineRows.map((row, index) => ({
        title: row.item.title,
        level: row.depth + 1,
        target: String(index),
      })),
    );
  }, [onOutlineChange, outlineRows]);

  useEffect(() => {
    onRegisterOutlineNavigator?.((item) => {
      const index = Number(item.target);
      const row = outlineRowsRef.current[index];
      if (row) {
        outline.activate(row.item.ref);
      }
    });
    return () => onRegisterOutlineNavigator?.(null);
  }, [onRegisterOutlineNavigator, outline]);

  return (
    <>
      <p className="muted pdf-hint">{t(locale, "pdfAnnotHint")}</p>
      <div className="pdf-toolbar">
        <PdfExportButton
          onBytes={onSaveIncremental}
          label={t(locale, "pdfSaveIncremental")}
        />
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
        <button
          type="button"
          aria-pressed={activeToolId === "pointer"}
          onClick={() => interaction.activateTool("pointer")}
        >
          {t(locale, "pdfToolSelect")}
        </button>
        <button
          type="button"
          aria-pressed={activeToolId === "highlight"}
          onClick={() => interaction.activateTool("highlight")}
        >
          {t(locale, "pdfToolHighlight")}
        </button>
        <button
          type="button"
          aria-pressed={activeToolId === "underline"}
          onClick={() => interaction.activateTool("underline")}
        >
          {t(locale, "pdfToolUnderline")}
        </button>
        <button
          type="button"
          aria-pressed={activeToolId === "note"}
          onClick={() => interaction.activateTool("note")}
        >
          {t(locale, "pdfToolNote")}
        </button>
        <button
          type="button"
          aria-pressed={activeToolId === "free-text"}
          onClick={() => interaction.activateTool("free-text")}
        >
          {t(locale, "pdfToolFreeText")}
        </button>
        <button
          type="button"
          aria-pressed={activeToolId === "ink"}
          onClick={() => interaction.activateTool("ink")}
        >
          {t(locale, "pdfToolInk")}
        </button>
        <button
          type="button"
          disabled={!zoomOut.enabled}
          onClick={() => void zoomOut.run()}
        >
          {t(locale, "pdfZoomOut")}
        </button>
        <button
          type="button"
          disabled={!zoomIn.enabled}
          onClick={() => void zoomIn.run()}
        >
          {t(locale, "pdfZoomIn")}
        </button>
      </div>
      <SelectionClipboard />
      {showThumbnails ? (
        <PdfThumbnails locale={locale} />
      ) : null}
      <Stage
        style={{ height: "calc(70vh - 5rem)" }}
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