import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type {
  MarkdownFormatAction,
  MarkdownFormatApi,
} from "@/features/markdown/markdown-engine";

interface MarkdownFormatBarProps {
  locale: Locale;
  api: MarkdownFormatApi | null;
}

const TOOLS: {
  id: MarkdownFormatAction;
  label:
    | "toolHeading"
    | "toolBold"
    | "toolItalic"
    | "toolLink"
    | "toolList"
    | "toolCode";
  text: string;
  className: string;
}[] = [
  { id: "heading", label: "toolHeading", text: "H", className: "ws-tool" },
  { id: "bold", label: "toolBold", text: "B", className: "ws-tool" },
  {
    id: "italic",
    label: "toolItalic",
    text: "I",
    className: "ws-tool is-italic",
  },
  { id: "link", label: "toolLink", text: "↗", className: "ws-tool" },
  { id: "list", label: "toolList", text: "☷", className: "ws-tool" },
  { id: "code", label: "toolCode", text: "</>", className: "ws-tool is-code" },
];

export function MarkdownFormatBar({ locale, api }: MarkdownFormatBarProps) {
  const mode = api?.mode ?? "wysiwyg";

  return (
    <div
      className="ws-mdbar"
      role="toolbar"
      aria-label={t(locale, "markdownToolbar")}
    >
      <div className="ws-mdbar-tools">
        {TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className={tool.className}
            aria-label={t(locale, tool.label)}
            disabled={!api}
            onClick={() => api?.apply(tool.id)}
          >
            {tool.text}
          </button>
        ))}
      </div>
      <div
        className="ws-mode"
        role="radiogroup"
        aria-label={t(locale, "markdownWysiwyg")}
      >
        <button
          type="button"
          role="radio"
          aria-checked={mode === "wysiwyg"}
          className={mode === "wysiwyg" ? "is-selected" : ""}
          disabled={!api}
          onClick={() => api?.setMode("wysiwyg")}
        >
          {t(locale, "markdownWysiwyg")}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "source"}
          className={mode === "source" ? "is-selected" : ""}
          disabled={!api}
          onClick={() => api?.setMode("source")}
        >
          {t(locale, "markdownSource")}
        </button>
      </div>
    </div>
  );
}
