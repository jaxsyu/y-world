import {
  Component,
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import {
  applyMarkdownUpdate,
  isMarkdownDirty,
  loadMarkdown,
  markSaved,
} from "@/features/markdown/markdown-dirty";
import {
  MarkdownSpike,
  type MarkdownFormatApi,
  type MarkdownResolvedTheme,
} from "@/features/markdown/markdown-engine";
import type { DocxEngineHandle } from "@/features/docx/docx-engine";
import { isDocxEditingAllowed } from "@/features/docx/edit-policy";
import { useAppStore } from "@/app/store";
import type { FindController, FindCount } from "@/core/find-controller";
import {
  notifyEdit,
  readFileBytes,
  saveFileBytes,
  writeRecoverySnapshot,
} from "@/services/file-service";
import { perfMark } from "@/perf";

function EngineMounted({ phase }: { phase: string }) {
  useEffect(() => {
    perfMark(phase);
  }, [phase]);
  return null;
}

const DocxSpike = lazy(() => {
  perfMark("docx_import_start");
  return import("@/features/docx/docx-engine").then((m) => {
    perfMark("docx_import_end");
    return { default: m.DocxSpike };
  });
});
const PdfSpike = lazy(() => {
  perfMark("pdf_import_start");
  return import("@/features/pdf/pdf-engine").then((m) => {
    perfMark("pdf_import_end");
    return { default: m.PdfSpike };
  });
});

interface EngineHostProps {
  onLoadResult?: (ready: boolean) => void;
  file: OpenedFile;
  isActive?: boolean;
  locale: Locale;
  resolvedTheme: MarkdownResolvedTheme;
  findQuery: string;
  reloadNonce?: number;
  onOutlineChange?: (items: OutlineItem[]) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onRegisterSaveHandler?: (handler: (() => Promise<boolean>) | null) => void;
  onRegisterMarkdownExport?: (
    getter: (() => { serialized: string; displayName: string } | null) | null,
  ) => void;
  showPdfThumbnails?: boolean;
  thumbHost?: HTMLElement | null;
  onPdfExportCopy?: (bytes: Uint8Array) => void | Promise<void>;
  onRegisterBytesGetter?: (
    getter: (() => Promise<Uint8Array | null>) | null,
  ) => void;
  onRegisterFind?: (controller: FindController | null) => void;
  onFindCount?: (count: FindCount | null) => void;
  onRegisterFormat?: (api: MarkdownFormatApi | null) => void;
}

// Catch import / mount errors for a provisional tab without unmounting
// unrelated editors. Keep the wrapper stable when the transfer commits.
class LoadBoundary extends Component<{
  children: ReactNode;
  onLoadResult?: (ready: boolean) => void;
}> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    if (!this.props.onLoadResult) throw error;
    this.props.onLoadResult(false);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function EngineHost(props: EngineHostProps) {
  return (
    <LoadBoundary onLoadResult={props.onLoadResult}>
      <DocumentHost {...props} />
    </LoadBoundary>
  );
}

function DocumentHost({
  onLoadResult,
  file,
  isActive = true,
  locale,
  resolvedTheme,
  findQuery,
  reloadNonce = 0,
  onOutlineChange,
  onRegisterOutlineNavigator,
  onRegisterSaveHandler,
  onRegisterMarkdownExport,
  showPdfThumbnails = false,
  thumbHost = null,
  onPdfExportCopy,
  onRegisterBytesGetter,
  onRegisterFind,
  onFindCount,
  onRegisterFormat,
}: EngineHostProps) {
  const resultRef = useRef(onLoadResult);
  resultRef.current = onLoadResult;
  const reportLoad = useCallback((ok: boolean) => resultRef.current?.(ok), []);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [markdownBody, setMarkdownBody] = useState("");
  const [frontMatter, setFrontMatter] = useState<string | null>(null);
  const [encodingError, setEncodingError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const baselineSerialized = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const readMarkdownRef = useRef<(() => string | null) | null>(null);
  const editGenerations = useAppStore((s) => s.editGenerations);
  const tabDirty = useAppStore((s) =>
    s.tabs.some((tab) => tab.fileId === file.fileId && tab.dirty),
  );
  const setEditGeneration = useAppStore((s) => s.setEditGeneration);
  const setTabDirty = useAppStore((s) => s.setTabDirty);
  const setTabStatus = useAppStore((s) => s.setTabStatus);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const docxExportRef = useRef<DocxEngineHandle | null>(null);
  const docxEditNotifiedRef = useRef(false);
  const onOutlineRef = useRef(onOutlineChange);
  onOutlineRef.current = onOutlineChange;
  const registerDocxExport = useCallback((handle: DocxEngineHandle | null) => {
    docxExportRef.current = handle;
  }, []);
  const docxReadOnly =
    file.format === "docx" ? !isDocxEditingAllowed(file.displayName) : true;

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
            markDirty(
              isMarkdownDirty(
                cached.baselineSerialized,
                joinFrontMatter(cached.frontMatter, cached.body),
              ),
            );
          } else {
            const decoded = decodeMarkdownBytes(data);
            if (!decoded.ok) {
              setEncodingError(true);
              resultRef.current?.(false);
              return;
            }
            const split = splitFrontMatter(decoded.text);
            const loaded = loadMarkdown(decoded.text);
            setFrontMatter(split.frontMatter);
            setMarkdownBody(split.body);
            baselineSerialized.current = loaded.baseline;
            markDirty(loaded.dirty);
            setMarkdownTabState(file.fileId, {
              body: split.body,
              frontMatter: split.frontMatter,
              baselineSerialized: decoded.text,
            });
          }
        }
      } catch (e) {
        if (!cancelled) {
          resultRef.current?.(false);
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file.fileId, file.format, markDirty, reloadNonce]);

  useEffect(() => {
    if (!isActive || file.format !== "markdown" || !bytes || encodingError) {
      return;
    }
    onOutlineRef.current?.(markdownOutlineFromBody(markdownBody));
  }, [bytes, encodingError, file.format, isActive, markdownBody]);

  useEffect(() => {
    if (!tabDirty || !bytes) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!dirtyRef.current) {
        return;
      }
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
      void writeRecoverySnapshot(file.fileId, snapshotBytes, gen);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [
    bytes,
    editGenerations,
    file.fileId,
    file.format,
    frontMatter,
    markdownBody,
    tabDirty,
  ]);

  const persistMarkdown = (
    body: string,
    origins?: readonly (string | undefined)[],
  ) => {
    const wasDirty = dirtyRef.current;
    const next = applyMarkdownUpdate(
      {
        baseline: baselineSerialized.current ?? "",
        markdown: joinFrontMatter(frontMatter, markdownBody),
        dirty: wasDirty,
      },
      joinFrontMatter(frontMatter, body),
      origins,
    );
    baselineSerialized.current = next.baseline;
    setMarkdownBody(body);
    setMarkdownTabState(file.fileId, {
      body,
      frontMatter,
      baselineSerialized: next.baseline,
    });
    markDirty(next.dirty);
    if (next.dirty) {
      void notifyEdit(file.fileId).then((gen) => {
        setEditGeneration(file.fileId, gen);
      });
    } else if (wasDirty) {
      const gen = useAppStore.getState().editGenerations[file.fileId] ?? 0;
      void writeRecoverySnapshot(
        file.fileId,
        encodeMarkdownUtf8(joinFrontMatter(frontMatter, body)),
        gen,
      );
    }
  };

  const applySaveResult = useCallback(
    (
      ok: boolean,
      error: "conflict" | "io" | "editGenerationMismatch" | undefined,
      stillDirty: boolean,
    ) => {
      if (!ok) {
        setTabStatus(file.fileId, error === "conflict" ? "conflict" : "error");
        return false;
      }
      if (stillDirty) {
        setTabStatus(file.fileId, "dirty");
        markDirty(true);
        return false;
      }
      markDirty(false);
      return true;
    },
    [file.fileId, markDirty, setTabStatus],
  );

  const saveMarkdown = useCallback(async () => {
    const liveBody = readMarkdownRef.current?.() ?? markdownBody;
    const serialized = joinFrontMatter(frontMatter, liveBody);
    if (!isMarkdownDirty(baselineSerialized.current ?? "", serialized)) {
      markDirty(false);
      return;
    }
    setMarkdownBody(liveBody);
    markDirty(true);
    setTabStatus(file.fileId, "saving");
    const gen = editGenerations[file.fileId] ?? 0;
    const body = encodeMarkdownUtf8(serialized);
    const result = await saveFileBytes(file.fileId, body, gen);
    if (!applySaveResult(result.ok, result.error, result.stillDirty)) {
      return;
    }
    const saved = markSaved(
      {
        baseline: baselineSerialized.current ?? "",
        markdown: serialized,
        dirty: true,
      },
      true,
    );
    baselineSerialized.current = saved.baseline;
    setMarkdownTabState(file.fileId, {
      body: liveBody,
      frontMatter,
      baselineSerialized: saved.baseline,
    });
    markDirty(saved.dirty);
  }, [
    applySaveResult,
    editGenerations,
    file.fileId,
    frontMatter,
    markdownBody,
    markDirty,
    setTabStatus,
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
      setTabStatus(file.fileId, "error");
      return false;
    }
    setTabStatus(file.fileId, "saving");
    try {
      const exported = await docxExportRef.current.exportDocx();
      const gen = editGenerations[file.fileId] ?? 0;
      const result = await saveFileBytes(file.fileId, exported, gen);
      if (!applySaveResult(result.ok, result.error, result.stillDirty)) {
        return false;
      }
      docxEditNotifiedRef.current = false;
      return true;
    } catch {
      setTabStatus(file.fileId, "error");
      return false;
    }
  }, [
    applySaveResult,
    docxReadOnly,
    editGenerations,
    file.fileId,
    setTabStatus,
  ]);

  useEffect(() => {
    if (file.format !== "markdown" && file.format !== "docx") {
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
  }, [file.format, onRegisterSaveHandler, saveDocx, saveMarkdown]);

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
    pdfBytesRef.current = pdfBytes;
    const bumped = await notifyEdit(file.fileId);
    setEditGeneration(file.fileId, bumped);
    markDirty(true);
    setTabStatus(file.fileId, "saving");
    const result = await saveFileBytes(file.fileId, pdfBytes, bumped);
    applySaveResult(result.ok, result.error, result.stillDirty);
  };

  useEffect(() => {
    if (!isActive) {
      return;
    }
    onRegisterBytesGetter?.(async () => {
      if (file.format === "markdown") {
        return encodeMarkdownUtf8(joinFrontMatter(frontMatter, markdownBody));
      }
      if (file.format === "docx") {
        if (!docxExportRef.current?.isReady()) {
          return null;
        }
        return docxExportRef.current.exportDocx();
      }
      if (file.format === "pdf") {
        return pdfBytesRef.current;
      }
      return null;
    });
    return () => onRegisterBytesGetter?.(null);
  }, [file.format, frontMatter, isActive, markdownBody, onRegisterBytesGetter]);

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
    return <p className="warn">{t(locale, "encodingError")}</p>;
  }

  return (
    <div className="engine-host">
      {file.format === "markdown" ? (
        <MarkdownSpike
          onLoadResult={onLoadResult ? reportLoad : undefined}
          key={file.fileId}
          file={file}
          locale={locale}
          resolvedTheme={resolvedTheme}
          initialBody={markdownBody}
          onRegisterReader={(reader) => {
            readMarkdownRef.current = reader;
          }}
          onChange={(next, origins) => persistMarkdown(next, origins)}
          onRegisterOutlineNavigator={onRegisterOutlineNavigator}
          onRegisterFormat={
            isActive && file.format === "markdown"
              ? onRegisterFormat
              : undefined
          }
        />
      ) : null}
      {file.format === "docx" ? (
        <Suspense fallback={<p>{t(locale, "loading")}</p>}>
          <EngineMounted phase="docx_mounted" />
          <DocxSpike
            file={file}
            bytes={bytes}
            locale={locale}
            readOnly={docxReadOnly}
            findQuery={isActive ? findQuery : ""}
            isActive={isActive}
            onRegisterFind={isActive ? onRegisterFind : undefined}
            onFindCount={isActive ? onFindCount : undefined}
            onOutlineChange={onOutlineChange}
            onRegisterOutlineNavigator={onRegisterOutlineNavigator}
            onRegisterExport={registerDocxExport}
            onDirty={markDocxDirty}
          />
        </Suspense>
      ) : null}
      {file.format === "pdf" ? (
        <Suspense fallback={<p>{t(locale, "loading")}</p>}>
          <EngineMounted phase="pdf_mounted" />
          <PdfSpike
            onLoadResult={onLoadResult ? reportLoad : undefined}
            file={file}
            bytes={bytes}
            locale={locale}
            findQuery={isActive ? findQuery : ""}
            isActive={isActive}
            onRegisterFind={isActive ? onRegisterFind : undefined}
            onFindCount={isActive ? onFindCount : undefined}
            onOutlineChange={onOutlineChange}
            onRegisterOutlineNavigator={onRegisterOutlineNavigator}
            onSaveIncremental={(pdf) => void savePdfBytes(pdf)}
            onExportCopy={onPdfExportCopy}
            showThumbnails={showPdfThumbnails}
            thumbHost={thumbHost}
          />
        </Suspense>
      ) : null}
      {file.format === "unknown" ? (
        <p>不支持的格式（仅 md / docx / pdf）</p>
      ) : null}
    </div>
  );
}
