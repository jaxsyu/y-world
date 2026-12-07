import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile } from "@/core/document-engine";
import type { OutlineItem } from "@/core/document-engine";
import {
  decodeMarkdownBytes,
  encodeMarkdownUtf8,
} from "@/core/markdown-encoding";
import {
  getMarkdownTabState,
  setMarkdownTabState,
} from "@/core/markdown-tab-cache";
import {
  joinFrontMatter,
  markdownOutlineFromBody,
  splitFrontMatter,
} from "@/core/markdown-front-matter";
import { MarkdownSpike } from "@/features/markdown/markdown-engine";
import type { DocxEngineHandle } from "@/features/docx/docx-engine";
import { isDocxEditingAllowed } from "@/features/docx/edit-policy";
import { useAppStore } from "@/app/store";
import {
  notifyEdit,
  readFileBytes,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";

const DocxSpike = lazy(() =>
  import("@/features/docx/docx-engine").then((m) => ({ default: m.DocxSpike })),
);
const PdfSpike = lazy(() =>
  import("@/features/pdf/pdf-engine").then((m) => ({ default: m.PdfSpike })),
);

interface EngineHostProps {
  file: OpenedFile;
  isActive?: boolean;
  locale: Locale;
  findQuery: string;
  onOutlineChange: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onRegisterSaveHandler?: (
    handler: (() => Promise<boolean>) | null,
  ) => void;
  onRegisterMarkdownExport?: (
    getter: (() => { serialized: string; displayName: string } | null) | null,
  ) => void;
  showPdfThumbnails?: boolean;
  onPdfExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
}

export function EngineHost({
  file,
  isActive = true,
  locale,
  findQuery,
  onOutlineChange,
  onRegisterOutlineNavigator,
  onRegisterSaveHandler,
  onRegisterMarkdownExport,
  showPdfThumbnails = false,
  onPdfExportCopy,
}: EngineHostProps) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [markdownBody, setMarkdownBody] = useState("");
  const [frontMatter, setFrontMatter] = useState<string | null>(null);
  const [encodingError, setEncodingError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const baselineSerialized = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const editGenerations = useAppStore((s) => s.editGenerations);
  const setEditGeneration = useAppStore((s) => s.setEditGeneration);
  const setTabDirty = useAppStore((s) => s.setTabDirty);
  const docxExportRef = useRef<DocxEngineHandle | null>(null);
  const docxEditNotifiedRef = useRef(false);
  const registerDocxExport = useCallback((handle: DocxEngineHandle | null) => {
    docxExportRef.current = handle;
  }, []);
  const docxReadOnly = file.format === "docx"
    ? !isDocxEditingAllowed(file.displayName)
    : true;

  const markDirty = useCallback(
    (dirty: boolean) => {
      dirtyRef.current = dirty;
      setTabDirty(file.fileId, dirty);
    },
    [file.fileId, setTabDirty],
  );

  useEffect(() => {
    let cancelled = false;
    setBytes(null);
    setError(null);
    setEncodingError(false);
    void (async () => {
      try {
        const data = await readFileBytes(file.fileId);
        if (cancelled) {
          return;
        }
        setBytes(data);
        if (file.format === "docx") {
          docxEditNotifiedRef.current = false;
        }
        if (file.format === "markdown") {
          const cached = getMarkdownTabState(file.fileId);
          if (cached) {
            setFrontMatter(cached.frontMatter);
            setMarkdownBody(cached.body);
            baselineSerialized.current = cached.baselineSerialized;
            onOutlineChange(markdownOutlineFromBody(cached.body));
            markDirty(
              joinFrontMatter(cached.frontMatter, cached.body) !==
                cached.baselineSerialized,
            );
          } else {
            const decoded = decodeMarkdownBytes(data);
            if (!decoded.ok) {
              setEncodingError(true);
              return;
            }
            const split = splitFrontMatter(decoded.text);
            setFrontMatter(split.frontMatter);
            setMarkdownBody(split.body);
            baselineSerialized.current = decoded.text;
            onOutlineChange(markdownOutlineFromBody(split.body));
            markDirty(false);
            setMarkdownTabState(file.fileId, {
              body: split.body,
              frontMatter: split.frontMatter,
              baselineSerialized: decoded.text,
            });
          }
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file.fileId, file.format, markDirty, onOutlineChange]);

  useEffect(() => {
    if (!dirtyRef.current || !bytes) {
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        const gen = editGenerations[file.fileId] ?? 0;
        let snapshotBytes = bytes;
        if (file.format === "markdown") {
          const serialized = joinFrontMatter(frontMatter, markdownBody);
          snapshotBytes = encodeMarkdownUtf8(serialized);
        }
        // DOCX: do not call export() in background — v2 save bridge can dispose the host.
        if (file.format === "docx") {
          return;
        }
        await writeRecoverySnapshot(file.fileId, snapshotBytes, gen);
      })();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [
    bytes,
    editGenerations,
    file.fileId,
    file.format,
    frontMatter,
    markdownBody,
  ]);

  const persistMarkdown = async (body: string) => {
    setMarkdownBody(body);
    onOutlineChange(markdownOutlineFromBody(body));
    const serialized = joinFrontMatter(frontMatter, body);
    const isDirty = serialized !== baselineSerialized.current;
    setMarkdownTabState(file.fileId, {
      body,
      frontMatter,
      baselineSerialized: baselineSerialized.current ?? serialized,
    });
    markDirty(isDirty);
    if (isDirty) {
      const gen = await notifyEdit(file.fileId);
      setEditGeneration(file.fileId, gen);
    }
  };

  const saveMarkdown = useCallback(async () => {
    if (!dirtyRef.current) {
      return;
    }
    const serialized = joinFrontMatter(frontMatter, markdownBody);
    const gen = editGenerations[file.fileId] ?? 0;
    const body = encodeMarkdownUtf8(serialized);
    const result = await saveFileBytes(file.fileId, body, gen);
    if (!result.ok) {
      setError(result.error ?? "save_failed");
      return;
    }
    baselineSerialized.current = serialized;
    setMarkdownTabState(file.fileId, {
      body: markdownBody,
      frontMatter,
      baselineSerialized: serialized,
    });
    markDirty(false);
    setError(null);
  }, [
    editGenerations,
    file.fileId,
    frontMatter,
    markdownBody,
    markDirty,
  ]);

  const markDocxDirty = useCallback(() => {
    if (docxReadOnly) {
      return;
    }
    markDirty(true);
    if (docxEditNotifiedRef.current) {
      return;
    }
    docxEditNotifiedRef.current = true;
    void (async () => {
      const gen = await notifyEdit(file.fileId);
      setEditGeneration(file.fileId, gen);
    })();
  }, [docxReadOnly, file.fileId, markDirty, setEditGeneration]);

  const saveDocx = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current || docxReadOnly || !docxExportRef.current) {
      return true;
    }
    if (!docxExportRef.current.isReady()) {
      setError("docx_not_ready");
      return false;
    }
    try {
      const exported = await docxExportRef.current.exportDocx();
      const gen = editGenerations[file.fileId] ?? 0;
      const result = await saveFileBytes(file.fileId, exported, gen);
      if (!result.ok) {
        setError(result.error ?? "save_failed");
        return false;
      }
      docxEditNotifiedRef.current = false;
      markDirty(false);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [
    docxReadOnly,
    editGenerations,
    file.fileId,
    markDirty,
  ]);

  useEffect(() => {
    if (!isActive || (file.format !== "markdown" && file.format !== "docx")) {
      return;
    }
    const handler = async () => {
      if (file.format === "markdown") {
        if (!dirtyRef.current) {
          return true;
        }
        await saveMarkdown();
        return !dirtyRef.current;
      }
      return saveDocx();
    };
    onRegisterSaveHandler?.(handler);
    return () => onRegisterSaveHandler?.(null);
  }, [file.format, isActive, onRegisterSaveHandler, saveDocx, saveMarkdown]);

  useEffect(() => {
    if (!isActive || file.format !== "markdown") {
      return;
    }
    onRegisterMarkdownExport?.(() => ({
      serialized: joinFrontMatter(frontMatter, markdownBody),
      displayName: file.displayName,
    }));
    return () => onRegisterMarkdownExport?.(null);
  }, [
    file.displayName,
    file.format,
    frontMatter,
    isActive,
    markdownBody,
    onRegisterMarkdownExport,
  ]);

  const savePdfBytes = async (pdfBytes: Uint8Array) => {
    const bumped = await notifyEdit(file.fileId);
    setEditGeneration(file.fileId, bumped);
    markDirty(true);
    const result = await saveFileBytes(file.fileId, pdfBytes, bumped);
    if (!result.ok) {
      setError(result.error ?? "save_failed");
      return;
    }
    markDirty(false);
  };

  if (error) {
    return (
      <p className="error">
        {t(locale, "errorPrefix")}：{error}
      </p>
    );
  }
  if (!bytes) {
    return <p>{t(locale, "loading")}</p>;
  }
  if (encodingError) {
    return (
      <p className="warn">{t(locale, "encodingError")}</p>
    );
  }

  return (
    <div className="engine-host">
      <header className="file-header">
        <h2>{file.displayName}</h2>
        {file.format === "markdown" || (file.format === "docx" && !docxReadOnly) ? (
          <button
            type="button"
            onClick={() =>
              void (file.format === "markdown" ? saveMarkdown() : saveDocx())
            }
          >
            {t(locale, "save")}
          </button>
        ) : null}
      </header>
      {file.format === "markdown" ? (
        <MarkdownSpike
          key={file.fileId}
          file={file}
          initialBody={markdownBody}
          onChange={(next) => void persistMarkdown(next)}
        />
      ) : null}
      {file.format === "docx" ? (
        <Suspense fallback={<p>{t(locale, "loading")}</p>}>
          <DocxSpike
            file={file}
            bytes={bytes}
            locale={locale}
            readOnly={docxReadOnly}
            findQuery={findQuery}
            onOutlineChange={onOutlineChange}
            onRegisterOutlineNavigator={onRegisterOutlineNavigator}
            onRegisterExport={registerDocxExport}
            onDirty={markDocxDirty}
          />
        </Suspense>
      ) : null}
      {file.format === "pdf" ? (
        <Suspense fallback={<p>{t(locale, "loading")}</p>}>
          <PdfSpike
            file={file}
            bytes={bytes}
            locale={locale}
            findQuery={findQuery}
            onOutlineChange={onOutlineChange}
            onRegisterOutlineNavigator={onRegisterOutlineNavigator}
            onSaveIncremental={(pdf) => void savePdfBytes(pdf)}
            onExportCopy={onPdfExportCopy}
            showThumbnails={showPdfThumbnails}
          />
        </Suspense>
      ) : null}
      {file.format === "unknown" ? (
        <p>不支持的格式（仅 md / docx / pdf）</p>
      ) : null}
    </div>
  );
}