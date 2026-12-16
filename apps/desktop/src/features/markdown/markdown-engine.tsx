import { Crepe } from "@milkdown/crepe";
import { setCodeMirrorTheme } from "@milkdown/crepe/feature/code-mirror";
import { oneDark } from "@codemirror/theme-one-dark";
import "@/features/markdown/markdown-crepe-theme.css";
import { commandsCtx, editorViewCtx, nodeViewCtx } from "@milkdown/kit/core";
import { listenerConfigCtx, listenerCtx } from "@milkdown/kit/plugin/listener";
import {
  bulletListSchema,
  headingSchema,
  inlineCodeSchema,
  paragraphSchema,
  setBlockTypeCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  wrapInBlockTypeCommand,
} from "@milkdown/kit/preset/commonmark";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown as markdownLang } from "@codemirror/lang-markdown";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  indentOnInput,
} from "@codemirror/language";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OpenedFile, OutlineItem } from "@/core/document-engine";
import { markdownHeadingOffset, scanMarkdownHeadings } from "@/core/markdown-outline";
import { perfMark } from "@/perf";
import { footnoteTooltipPlugin } from "@/features/markdown/footnote-tooltip";
import { htmlInlinePlugin } from "@/features/markdown/html-inline-decorations";
import { htmlMergePlugin } from "@/features/markdown/html-merge";
import { linkDefinitionPlugin } from "@/features/markdown/link-definition";
import {
  htmlNodeView,
  resolveMarkdownImageSrc,
  uploadMarkdownImage,
} from "@/features/markdown/markdown-asset-client";
import { imageErrorDataUrl } from "@/features/markdown/markdown-asset-ref";
import { looseImagePlugin } from "@/features/markdown/loose-image";
import {
  bindMermaidChrome,
  refreshMermaidTheme,
  renderMermaidPreview,
} from "@/features/markdown/mermaid-preview";

export type MarkdownFormatAction =
  "heading" | "bold" | "italic" | "link" | "list" | "code";

export type MarkdownEditorMode = "wysiwyg" | "source";

export type MarkdownResolvedTheme = "light" | "dark";

function codeMirrorTheme(theme: MarkdownResolvedTheme): Extension {
  return theme === "dark" ? oneDark : [];
}

function sourceHighlight(theme: MarkdownResolvedTheme): Extension {
  return theme === "dark" ? oneDark : syntaxHighlighting(defaultHighlightStyle);
}

function applyCrepeCodeTheme(crepe: Crepe, theme: MarkdownResolvedTheme) {
  try {
    crepe.editor.action(setCodeMirrorTheme(codeMirrorTheme(theme)));
  } catch {
    /* editor is still starting */
  }
}

export interface MarkdownFormatApi {
  mode: MarkdownEditorMode;
  setMode: (mode: MarkdownEditorMode) => void;
  apply: (action: MarkdownFormatAction) => void;
}

interface MarkdownSpikeProps {
  onLoadResult?: (ready: boolean) => void;
  file: OpenedFile;
  locale: Locale;
  resolvedTheme: MarkdownResolvedTheme;
  initialBody: string;
  onChange: (
    markdown: string,
    origins?: readonly (string | undefined)[],
  ) => void;
  onRegisterReader?: (reader: (() => string | null) | null) => void;
  onRegisterOutlineNavigator?: (
    handler: ((item: OutlineItem) => void) | null,
  ) => void;
  onRegisterFormat?: (api: MarkdownFormatApi | null) => void;
}

/** Markdown ATX headings only. Headings inside rendered HTML are not outline entries. */
export function markdownOutlineHeading(
  root: ParentNode,
  index: number,
): Element | undefined {
  return [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(
    (node) => node.closest('.yw-html, [data-type="footnote_definition"]') == null,
  )[index];
}

function applyWysiwyg(crepe: Crepe, action: MarkdownFormatAction) {
  crepe.editor.action((ctx) => {
    const commands = ctx.get(commandsCtx);
    const view = ctx.get(editorViewCtx);
    if (action === "bold") {
      commands.call(toggleStrongCommand.key);
    } else if (action === "italic") {
      commands.call(toggleEmphasisCommand.key);
    } else if (action === "code") {
      const { state } = view;
      const markType = inlineCodeSchema.type(ctx);
      if (state.selection.empty) {
        const active =
          state.storedMarks?.some((mark) => mark.type === markType) ||
          state.selection.$from.marks().some((mark) => mark.type === markType);
        view.dispatch(
          active
            ? state.tr.removeStoredMark(markType)
            : state.tr.addStoredMark(markType.create()),
        );
      } else {
        commands.call(toggleInlineCodeCommand.key);
      }
    } else if (action === "list") {
      commands.call(wrapInBlockTypeCommand.key, {
        nodeType: bulletListSchema.type(ctx),
      });
    } else if (action === "heading") {
      const heading = headingSchema.type(ctx);
      const isHeading = view.state.selection.$from.parent.type === heading;
      if (isHeading) {
        commands.call(setBlockTypeCommand.key, {
          nodeType: paragraphSchema.type(ctx),
        });
      } else {
        commands.call(setBlockTypeCommand.key, {
          nodeType: heading,
          attrs: { level: 2 },
        });
      }
    } else {
      commands.call(toggleLinkCommand.key, { href: "https://" });
    }
    view.focus();
  });
}

function applySource(view: EditorView, action: MarkdownFormatAction) {
  if (action === "heading") {
    const line = view.state.doc.lineAt(view.state.selection.main.from);
    const next = /^(#{1,6})\s+/.test(line.text)
      ? line.text.replace(/^(#{1,6})\s+/, "")
      : `## ${line.text}`;
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: next },
      selection: EditorSelection.cursor(line.from + next.length),
    });
    view.focus();
    return;
  }
  if (action === "list") {
    const { from, to } = view.state.selection.main;
    const start = view.state.doc.lineAt(from).from;
    const end = view.state.doc.lineAt(to).to;
    const text = view.state.sliceDoc(start, end);
    if (!text) {
      view.dispatch({
        changes: { from: start, to: end, insert: "- " },
        selection: EditorSelection.cursor(start + 2),
      });
      view.focus();
      return;
    }
    const lines = text.split("\n");
    const listed = lines.every(
      (line) => line.length === 0 || /^[-*]\s+/.test(line),
    );
    const next = lines
      .map((line) => {
        if (!line) {
          return line;
        }
        return listed ? line.replace(/^[-*]\s+/, "") : `- ${line}`;
      })
      .join("\n");
    view.dispatch({
      changes: { from: start, to: end, insert: next },
      selection: EditorSelection.cursor(start + next.length),
    });
    view.focus();
    return;
  }
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  let before = "";
  let after = "";
  if (action === "bold") {
    before = "**";
    after = "**";
  } else if (action === "italic") {
    before = "*";
    after = "*";
  } else if (action === "code") {
    if (selected.includes("\n")) {
      before = "```\n";
      after = "\n```";
    } else {
      before = "`";
      after = "`";
    }
  } else {
    before = "[";
    after = "](https://)";
  }
  const insert = before + selected + after;
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(
      selected ? from + insert.length : from + before.length,
    ),
  });
  view.focus();
}

export function MarkdownSpike({
  onLoadResult,
  file,
  locale,
  resolvedTheme,
  initialBody,
  onChange,
  onRegisterReader,
  onRegisterOutlineNavigator,
  onRegisterFormat,
}: MarkdownSpikeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const sourceViewRef = useRef<EditorView | null>(null);
  const sourceHostRef = useRef<HTMLDivElement>(null);
  const fileIdRef = useRef(file.fileId);
  const onChangeRef = useRef(onChange);
  const crepeReadyRef = useRef(false);
  const resolvedThemeRef = useRef(resolvedTheme);
  const sourceThemeCompartmentRef = useRef(new Compartment());
  const [mode, setMode] = useState<MarkdownEditorMode>("wysiwyg");
  resolvedThemeRef.current = resolvedTheme;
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
        const offset = markdownHeadingOffset(view.state.doc.toString(), index);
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
            coords.top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop;
          scroller.scrollTo({ top: Math.max(0, top - 24) });
        }
        return;
      }
      const domIndex = scanMarkdownHeadings(initialBody)[index]?.domIndex;
      const heading = hostRef.current && domIndex != null
        ? markdownOutlineHeading(hostRef.current, domIndex)
        : undefined;
      heading?.scrollIntoView({ block: "start" });
    });
    return () => onRegisterOutlineNavigator(null);
  }, [initialBody, onRegisterOutlineNavigator]);

  useEffect(() => {
    if (mode !== "wysiwyg" || !hostRef.current) {
      return;
    }
    const host = hostRef.current;
    const openFileId = file.fileId;
    // Seed once per file/mode — must NOT depend on live initialBody or every keystroke remounts Crepe.
    const bodyForCrepe = initialBody;
    host.replaceChildren();

    const imageErrorLabel = t(locale, "imageLoadFailed");
    const crepe = new Crepe({
      root: host,
      defaultValue: bodyForCrepe,
      preserveSource: true,
      featureConfigs: {
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) =>
            resolveMarkdownImageSrc(openFileId, url, imageErrorLabel),
          onUpload: (image) => uploadMarkdownImage(openFileId, image),
          inlineOnUpload: (image) => uploadMarkdownImage(openFileId, image),
          blockOnUpload: (image) => uploadMarkdownImage(openFileId, image),
        },
        [Crepe.Feature.CodeMirror]: {
          copyText: t(locale, "codeCopy"),
          previewOnlyByDefault: true,
          previewLabel: t(locale, "codePreview"),
          previewLoading: t(locale, "mermaidLoading"),
          theme: codeMirrorTheme(resolvedThemeRef.current),
          previewToggleText: (previewOnly) =>
            previewOnly ? t(locale, "codeEdit") : t(locale, "codePreview"),
          renderPreview: (language, content, applyPreview) =>
            renderMermaidPreview(
              language,
              content,
              {
                loading: t(locale, "mermaidLoading"),
                failure: t(locale, "mermaidFailed"),
                layoutStack: t(locale, "mermaidLayoutStack"),
                layoutSide: t(locale, "mermaidLayoutSide"),
                fullscreen: t(locale, "mermaidFullscreen"),
                zoomIn: t(locale, "mermaidZoomIn"),
                zoomOut: t(locale, "mermaidZoomOut"),
                zoomReset: t(locale, "mermaidZoomReset"),
              },
              applyPreview,
            ),
        },
      },
    });
    const unbindMermaid = bindMermaidChrome(host);
    crepe.editor
      .use(looseImagePlugin)
      .use(htmlMergePlugin)
      .use(linkDefinitionPlugin)
      .use(footnoteTooltipPlugin)
      .use(htmlInlinePlugin)
      .config((ctx) => {
        ctx.update(listenerConfigCtx, (value) => ({ ...value, debounce: 0 }));
        ctx.update(nodeViewCtx, (views) => {
          const htmlView = [
            "html",
            htmlNodeView(openFileId, imageErrorLabel),
          ] as (typeof views)[number];
          return [...views.filter(([id]) => id !== "html"), htmlView];
        });
      });
    const onImgError = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) {
        return;
      }
      if (target.dataset.ywImageError === "1") {
        return;
      }
      target.dataset.ywImageError = "1";
      target.src = imageErrorDataUrl(imageErrorLabel);
    };
    host.addEventListener("error", onImgError, true);
    crepeRef.current = crepe;
    crepeReadyRef.current = false;
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, next, _prev, info) => {
        if (fileIdRef.current !== openFileId) {
          return;
        }
        onChangeRef.current(next, info.origins);
      });
    });
    void crepe
      .create()
      .then(() => {
        if (fileIdRef.current !== openFileId || crepeRef.current !== crepe) {
          return;
        }
        crepeReadyRef.current = true;
        applyCrepeCodeTheme(crepe, resolvedThemeRef.current);
        onLoadResult?.(true);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            perfMark("first_screen");
          });
        });
      })
      .catch((error: unknown) => {
        if (crepeRef.current !== crepe) return;
        if (!onLoadResult) throw error;
        onLoadResult(false);
      });

    return () => {
      unbindMermaid();
      host.removeEventListener("error", onImgError, true);
      crepeReadyRef.current = false;
      crepe.destroy();
      crepeRef.current = null;
      host.replaceChildren();
    };
    // initialBody is read once per file or mode. Live edits must not rebuild Crepe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, file.fileId, locale]);

  useEffect(() => {
    if (mode !== "source" || !sourceHostRef.current) {
      return;
    }
    const openFileId = file.fileId;
    const state = EditorState.create({
      doc: initialBody,
      extensions: [
        history(),
        keymap.of([
          ...historyKeymap,
          indentWithTab,
          {
            key: "Mod-b",
            run: (view) => {
              applySource(view, "bold");
              return true;
            },
          },
          {
            key: "Mod-i",
            run: (view) => {
              applySource(view, "italic");
              return true;
            },
          },
          {
            key: "Mod-k",
            run: (view) => {
              applySource(view, "link");
              return true;
            },
          },
          ...defaultKeymap,
        ]),
        markdownLang(),
        sourceThemeCompartmentRef.current.of(
          sourceHighlight(resolvedThemeRef.current),
        ),
        indentOnInput(),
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
    onLoadResult?.(true);
    return () => {
      view.destroy();
      sourceViewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount source editor only on file/mode change
  }, [mode, file.fileId]);

  useEffect(() => {
    if (mode === "wysiwyg") {
      if (hostRef.current) refreshMermaidTheme(hostRef.current);
      const crepe = crepeRef.current;
      if (crepe && crepeReadyRef.current) {
        applyCrepeCodeTheme(crepe, resolvedTheme);
      }
      return;
    }
    const view = sourceViewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: sourceThemeCompartmentRef.current.reconfigure(
        sourceHighlight(resolvedTheme),
      ),
    });
  }, [mode, resolvedTheme]);

  const switchMode = async (next: MarkdownEditorMode) => {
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
  const switchModeRef = useRef(switchMode);
  switchModeRef.current = switchMode;

  useEffect(() => {
    if (!onRegisterReader) {
      return;
    }
    onRegisterReader(() => {
      if (modeRef.current === "source" && sourceViewRef.current) {
        return sourceViewRef.current.state.doc.toString();
      }
      const crepe = crepeRef.current;
      if (!crepe || !crepeReadyRef.current) {
        return null;
      }
      try {
        crepe.editor.action((ctx) => {
          ctx.get(listenerCtx).flush();
        });
        return crepe.getMarkdown();
      } catch {
        return null;
      }
    });
    return () => onRegisterReader(null);
  }, [onRegisterReader, mode]);

  const applyFormat = useCallback((action: MarkdownFormatAction) => {
    if (modeRef.current === "source" && sourceViewRef.current) {
      applySource(sourceViewRef.current, action);
      return;
    }
    const crepe = crepeRef.current;
    if (!crepe || !crepeReadyRef.current) {
      return;
    }
    try {
      applyWysiwyg(crepe, action);
    } catch {
      /* editor is still starting */
    }
  }, []);

  useEffect(() => {
    if (!onRegisterFormat) {
      return;
    }
    onRegisterFormat({
      mode,
      setMode: (next) => {
        void switchModeRef.current(next);
      },
      apply: applyFormat,
    });
    return () => onRegisterFormat(null);
  }, [applyFormat, mode, onRegisterFormat]);

  return (
    <div
      className="markdown-spike"
      data-file-id={file.fileId}
      onKeyDownCapture={(event) => {
        if (mode !== "wysiwyg") {
          return;
        }
        if (
          !(event.metaKey || event.ctrlKey) ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        if (event.key.toLowerCase() !== "k") {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        applyFormat("link");
      }}
    >
      {mode === "wysiwyg" ? (
        <div ref={hostRef} className="crepe-host" />
      ) : (
        <div ref={sourceHostRef} className="source-host" />
      )}
    </div>
  );
}
