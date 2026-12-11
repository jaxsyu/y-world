import type { Ref } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OutlineItem } from "@/core/document-engine";
import { OutlinePanel } from "./OutlinePanel";

interface DocumentSidebarProps {
  locale: Locale;
  format: "markdown" | "docx" | "pdf" | "unknown";
  panel: "outline" | "thumbnails";
  onPanel: (panel: "outline" | "thumbnails") => void;
  items: OutlineItem[];
  onItemClick: (item: OutlineItem) => void;
  thumbSlotRef: Ref<HTMLDivElement>;
  onCollapse?: () => void;
}

export function DocumentSidebar({
  locale,
  format,
  panel,
  onPanel,
  items,
  onItemClick,
  thumbSlotRef,
  onCollapse,
}: DocumentSidebarProps) {
  const showThumbs = format === "pdf" && panel === "thumbnails";

  return (
    <aside className="shell-sidebar">
      <div className="shell-side-head">
        {format === "pdf" ? (
          <div
            className="shell-segment"
            role="radiogroup"
            aria-label={t(locale, "outline")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={panel === "outline"}
              className={panel === "outline" ? "is-selected" : ""}
              onClick={() => onPanel("outline")}
            >
              {t(locale, "outline")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={panel === "thumbnails"}
              className={panel === "thumbnails" ? "is-selected" : ""}
              onClick={() => onPanel("thumbnails")}
            >
              {t(locale, "pdfThumbnails")}
            </button>
          </div>
        ) : (
          <h2 className="shell-side-title">{t(locale, "outline")}</h2>
        )}
        {onCollapse ? (
          <button
            type="button"
            className="shell-side-collapse"
            aria-label={t(locale, "sidebarHide")}
            onClick={onCollapse}
          >
            {t(locale, "outlineCollapse")}
          </button>
        ) : null}
      </div>
      {showThumbs ? (
        <div ref={thumbSlotRef} className="shell-thumb-slot" />
      ) : (
        <OutlinePanel locale={locale} items={items} onItemClick={onItemClick} />
      )}
    </aside>
  );
}
