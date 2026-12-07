import { Crepe } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { markdown as markdownLang } from "@codemirror/lang-markdown";
import { syntaxHighlighting, defaultHighlightStyle } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";

interface MarkdownSpikeProps {
  file: OpenedFile;
  locale: Locale;
  initialBody: string;
  onChange: (markdown: string) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
}

const HEADING_LINE = /^(#{1,6})\s+(.+)$/;

function headingOffset(text: string, index: number): number | null {
  let seen = 0;
  let pos = 0;
  for (const line of text.split("\n")) {
    if (HEADING_LINE.test(line.trim())) {
      if (seen === index) {
        return pos;
      }
      seen += 1;
    }
    pos += line.length + 1;
  }
  return null;
}

type EditorMode = "wysiwyg" | "source";

export function MarkdownSpike({
  file,
  locale,
  initialBody,
  onChange,
  onRegisterOutlineNavigator,
}: MarkdownSpikeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const sourceViewRef = useRef<EditorView | null>(null);
  const sourceHostRef = useRef<HTMLDivElement>(null);
  const fileIdRef = useRef(file.fileId);
  const onChangeRef = useRef(onChange);
  const [mode, setMode] = useState<EditorMode>("wysiwyg");
  const modeRef = useRef(mode);
  modeRef.current = mode;

  fileIdRef.current = file.fileId;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!onRegisterOutlineNavigator) {
      return;
    }
    onRegisterOutlineNavigator((item) => {
      const index = Number(item.target);
      if (!Number.isInteger(index) || index < 0) {
        return;
      }
      if (modeRef.current === "source" && sourceViewRef.current) {
        const view = sourceViewRef.current;
        const offset = headingOffset(view.state.doc.toString(), index);
        if (offset == null) {
          return;
        }
        view.dispatch({
          selection: EditorSelection.cursor(offset),
          scrollIntoView: true,
        });
        const coords = view.coordsAtPos(offset);
        const scroller = sourceHostRef.current?.closest(".markdown-spike");
        if (coords && scroller instanceof HTMLElement) {
          const top =
            coords.top - scroller.getBoundingClientRect().top + scroller.scrollTop;
          scroller.scrollTo({ top: Math.max(0, top - 24) });
        }
        return;
      }
      const heading = hostRef.current?.querySelectorAll(
        "h1, h2, h3, h4, h5, h6",
      )[index];
      heading?.scrollIntoView({ block: "start" });
    });
    return () => onRegisterOutlineNavigator(null);
  }, [onRegisterOutlineNavigator]);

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
      <div
        className="shell-segment markdown-mode"
        role="radiogroup"
        aria-label={t(locale, "markdownWysiwyg")}
      >
        <button
          type="button"
          role="radio"
          aria-checked={mode === "wysiwyg"}
          className={mode === "wysiwyg" ? "is-selected" : ""}
          onClick={() => void switchMode("wysiwyg")}
        >
          {t(locale, "markdownWysiwyg")}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "source"}
          className={mode === "source" ? "is-selected" : ""}
          onClick={() => void switchMode("source")}
        >
          {t(locale, "markdownSource")}
        </button>
      </div>
      {mode === "wysiwyg" ? (
        <div ref={hostRef} className="crepe-host" />
      ) : (
        <div ref={sourceHostRef} className="source-host" />
      )}
    </div>
  );
}