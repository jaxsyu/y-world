import { Crepe } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { markdown as markdownLang } from "@codemirror/lang-markdown";
import { syntaxHighlighting, defaultHighlightStyle } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import type { OpenedFile } from "@/core/document-engine";

interface MarkdownSpikeProps {
  file: OpenedFile;
  initialBody: string;
  onChange: (markdown: string) => void;
}

type EditorMode = "wysiwyg" | "source";

export function MarkdownSpike({
  file,
  initialBody,
  onChange,
}: MarkdownSpikeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const sourceViewRef = useRef<EditorView | null>(null);
  const sourceHostRef = useRef<HTMLDivElement>(null);
  const fileIdRef = useRef(file.fileId);
  const onChangeRef = useRef(onChange);
  const [mode, setMode] = useState<EditorMode>("wysiwyg");

  fileIdRef.current = file.fileId;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (mode !== "wysiwyg" || !hostRef.current) {
      return;
    }
    const host = hostRef.current;
    const openFileId = file.fileId;
    // Seed once per file/mode — must NOT depend on live initialBody or every keystroke remounts Crepe.
    const bodyForCrepe = initialBody;
    host.replaceChildren();

    const crepe = new Crepe({
      root: host,
      defaultValue: bodyForCrepe,
    });
    crepeRef.current = crepe;
    void crepe.create().then(() => {
      if (fileIdRef.current !== openFileId) {
        return;
      }
      crepe.on((listener) => {
        listener.markdownUpdated((_ctx, next) => {
          if (fileIdRef.current !== openFileId) {
            return;
          }
          onChangeRef.current(next);
        });
      });
    });

    return () => {
      crepe.destroy();
      crepeRef.current = null;
      host.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialBody only when file or mode changes
  }, [mode, file.fileId]);

  useEffect(() => {
    if (mode !== "source" || !sourceHostRef.current) {
      return;
    }
    const openFileId = file.fileId;
    const state = EditorState.create({
      doc: initialBody,
      extensions: [
        markdownLang(),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
      ],
    });
    const view = new EditorView({
      state,
      parent: sourceHostRef.current,
      dispatch(tr) {
        view.update([tr]);
        if (tr.docChanged && fileIdRef.current === openFileId) {
          const next = view.state.doc.toString();
          onChangeRef.current(next);
        }
      },
    });
    sourceViewRef.current = view;
    return () => {
      view.destroy();
      sourceViewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount source editor only on file/mode change
  }, [mode, file.fileId]);

  const switchMode = async (next: EditorMode) => {
    if (next === mode) {
      return;
    }
    if (mode === "wysiwyg" && crepeRef.current) {
      onChangeRef.current(crepeRef.current.getMarkdown());
    }
    if (mode === "source" && sourceViewRef.current) {
      onChangeRef.current(sourceViewRef.current.state.doc.toString());
    }
    setMode(next);
  };

  return (
    <div className="markdown-spike" data-file-id={file.fileId}>
      <div className="toolbar">
        <button type="button" onClick={() => void switchMode("wysiwyg")}>
          所见即所得
        </button>
        <button type="button" onClick={() => void switchMode("source")}>
          源码（CM6）
        </button>
        <span className="muted">表格 / 任务 / 公式 / 图片（Crepe 默认）</span>
      </div>
      {mode === "wysiwyg" ? (
        <div ref={hostRef} className="crepe-host" />
      ) : (
        <div ref={sourceHostRef} className="source-host" />
      )}
    </div>
  );
}