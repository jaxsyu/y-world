import { Crepe } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown as markdownLang } from "@codemirror/lang-markdown";
import { useEffect, useRef, useState } from "react";
import type { OpenedFile } from "@/core/document-engine";

interface MarkdownSpikeProps {
  file: OpenedFile;
  initialMarkdown: string;
  onChange: (markdown: string) => void;
}

type EditorMode = "wysiwyg" | "source";

const FIDELITY_SAMPLE = `---
title: M0 fidelity
---

# 标题 / Heading

中文 **粗体** 与 unknown-directive: keep-me

\`\`\`html
<div onclick="alert(1)">raw html block</div>
\`\`\`
`;

export function MarkdownSpike({
  file,
  initialMarkdown,
  onChange,
}: MarkdownSpikeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const sourceViewRef = useRef<EditorView | null>(null);
  const sourceHostRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<EditorMode>("wysiwyg");
  const [markdown, setMarkdown] = useState(initialMarkdown);

  useEffect(() => {
    setMarkdown(initialMarkdown);
  }, [initialMarkdown, file.fileId]);

  useEffect(() => {
    if (mode !== "wysiwyg" || !hostRef.current) {
      return;
    }
    const crepe = new Crepe({
      root: hostRef.current,
      defaultValue: markdown,
    });
    crepeRef.current = crepe;
    void crepe.create().then(() => {
      crepe.on((listener) => {
        listener.markdownUpdated((_ctx, next) => {
          setMarkdown(next);
          onChange(next);
        });
      });
    });

    return () => {
      crepe.destroy();
      crepeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount when switching to wysiwyg or file changes
  }, [mode, file.fileId]);

  useEffect(() => {
    if (mode !== "source" || !sourceHostRef.current) {
      return;
    }
    const state = EditorState.create({
      doc: markdown,
      extensions: [markdownLang(), EditorView.lineWrapping],
    });
    const view = new EditorView({
      state,
      parent: sourceHostRef.current,
      dispatch(tr) {
        view.update([tr]);
        if (tr.docChanged) {
          const next = view.state.doc.toString();
          setMarkdown(next);
          onChange(next);
        }
      },
    });
    sourceViewRef.current = view;
    return () => {
      view.destroy();
      sourceViewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount source editor per file/mode
  }, [mode, file.fileId]);

  const switchMode = async (next: EditorMode) => {
    if (next === mode) {
      return;
    }
    if (mode === "wysiwyg" && crepeRef.current) {
      setMarkdown(crepeRef.current.getMarkdown());
    }
    if (mode === "source" && sourceViewRef.current) {
      setMarkdown(sourceViewRef.current.state.doc.toString());
    }
    setMode(next);
  };

  const loadFidelityFixture = () => {
    setMarkdown(FIDELITY_SAMPLE);
    onChange(FIDELITY_SAMPLE);
    if (mode === "source" && sourceViewRef.current) {
      sourceViewRef.current.dispatch({
        changes: {
          from: 0,
          to: sourceViewRef.current.state.doc.length,
          insert: FIDELITY_SAMPLE,
        },
      });
    }
    void switchMode("wysiwyg");
  };

  return (
    <div className="markdown-spike">
      <div className="toolbar">
        <button type="button" onClick={() => void switchMode("wysiwyg")}>
          所见即所得
        </button>
        <button type="button" onClick={() => void switchMode("source")}>
          源码（CM6）
        </button>
        <button type="button" onClick={loadFidelityFixture}>
          加载保真样本
        </button>
        <span className="muted">在此测试中文输入法</span>
      </div>
      {mode === "wysiwyg" ? (
        <div ref={hostRef} className="crepe-host" />
      ) : (
        <div ref={sourceHostRef} className="source-host" />
      )}
    </div>
  );
}