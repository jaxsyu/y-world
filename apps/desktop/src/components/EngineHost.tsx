import { useEffect, useState } from "react";
import type { OpenedFile } from "@/core/document-engine";
import { readFileBytes } from "@/services/file-service";
import { MarkdownSpike } from "@/features/markdown/markdown-engine";
import { DocxSpike } from "@/features/docx/docx-engine";
import { PdfSpike } from "@/features/pdf/pdf-engine";
import { useAppStore } from "@/app/store";
import { notifyEdit, saveFileBytes } from "@/services/file-service";

interface EngineHostProps {
  file: OpenedFile;
}

export function EngineHost({ file }: EngineHostProps) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const editGenerations = useAppStore((s) => s.editGenerations);
  const setEditGeneration = useAppStore((s) => s.setEditGeneration);

  useEffect(() => {
    let cancelled = false;
    setBytes(null);
    setError(null);
    void (async () => {
      try {
        const data = await readFileBytes(file.fileId);
        if (cancelled) {
          return;
        }
        setBytes(data);
        if (file.format === "markdown") {
          setMarkdown(new TextDecoder().decode(data));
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
  }, [file.fileId, file.format]);

  const persistMarkdown = async (next: string) => {
    setMarkdown(next);
    const gen = await notifyEdit(file.fileId);
    setEditGeneration(file.fileId, gen);
  };

  const saveMarkdown = async () => {
    const gen = editGenerations[file.fileId] ?? 0;
    const body = new TextEncoder().encode(markdown);
    const result = await saveFileBytes(file.fileId, body, gen);
    if (!result.ok) {
      setError(result.error ?? "save_failed");
      return;
    }
    setError(null);
  };

  const savePdfBytes = async (pdfBytes: Uint8Array) => {
    const bumped = await notifyEdit(file.fileId);
    setEditGeneration(file.fileId, bumped);
    const result = await saveFileBytes(file.fileId, pdfBytes, bumped);
    if (!result.ok) {
      setError(result.error ?? "save_failed");
    }
  };

  if (error) {
    return <p className="error">错误：{error}</p>;
  }
  if (!bytes) {
    return <p>正在读取文件…</p>;
  }

  return (
    <div className="engine-host">
      <header className="file-header">
        <h2>{file.displayName}</h2>
        {file.format === "markdown" ? (
          <button type="button" onClick={() => void saveMarkdown()}>
            保存 Markdown
          </button>
        ) : null}
      </header>
      {file.format === "markdown" ? (
        <MarkdownSpike
          file={file}
          initialMarkdown={markdown}
          onChange={(next) => void persistMarkdown(next)}
        />
      ) : null}
      {file.format === "docx" ? (
        <DocxSpike file={file} bytes={bytes} readOnly />
      ) : null}
      {file.format === "pdf" ? (
        <PdfSpike
          file={file}
          bytes={bytes}
          onSaveIncremental={(pdf) => void savePdfBytes(pdf)}
        />
      ) : null}
      {file.format === "unknown" ? (
        <p>不支持的格式（M0 仅 md / docx / pdf）</p>
      ) : null}
    </div>
  );
}