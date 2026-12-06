import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OutlineItem } from "@/core/document-engine";

interface OutlinePanelProps {
  items: OutlineItem[];
  locale: Locale;
  onItemClick?: (item: OutlineItem) => void;
}

export function OutlinePanel({
  items,
  locale,
  onItemClick,
}: OutlinePanelProps) {
  if (items.length === 0) {
    return <p className="muted">{t(locale, "outlineEmpty")}</p>;
  }
  return (
    <ul className="outline-tree">
      {items.map((item, index) => (
        <li
          key={`${item.title}-${index}`}
          className={`outline-level-${Math.min(item.level, 3)}`}
        >
          <button
            type="button"
            disabled={!item.target && !onItemClick}
            onClick={() => onItemClick?.(item)}
          >
            {item.title}
          </button>
        </li>
      ))}
    </ul>
  );
}