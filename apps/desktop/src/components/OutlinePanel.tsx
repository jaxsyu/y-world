import { useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { OutlineItem } from "@/core/document-engine";
import { buildOutlineTree, type OutlineNode } from "@/core/outline-tree";

interface OutlinePanelProps {
  items: OutlineItem[];
  locale: Locale;
  onItemClick?: (item: OutlineItem) => void;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={open ? "outline-chevron is-open" : "outline-chevron"}
    >
      <path d="M4 2.5 8 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function OutlineBranch({
  node,
  path,
  locale,
  collapsed,
  onToggle,
  onItemClick,
}: {
  node: OutlineNode;
  path: string;
  locale: Locale;
  collapsed: ReadonlySet<string>;
  onToggle: (path: string) => void;
  onItemClick?: (item: OutlineItem) => void;
}) {
  const hasChildren = node.children.length > 0;
  const open = hasChildren && !collapsed.has(path);
  return (
    <li>
      <div className="outline-row">
        {hasChildren ? (
          <button
            type="button"
            className="outline-toggle"
            aria-expanded={open}
            aria-label={t(locale, open ? "outlineCollapse" : "outlineExpand")}
            onClick={() => onToggle(path)}
          >
            <Chevron open={open} />
          </button>
        ) : (
          <span className="outline-toggle is-leaf" />
        )}
        <button
          type="button"
          className="outline-title"
          onClick={() => onItemClick?.(node.item)}
        >
          {node.item.title}
        </button>
      </div>
      {open ? (
        <ul className="outline-children">
          {node.children.map((child, index) => (
            <OutlineBranch
              key={`${path}.${index}`}
              node={child}
              path={`${path}.${index}`}
              locale={locale}
              collapsed={collapsed}
              onToggle={onToggle}
              onItemClick={onItemClick}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function OutlinePanel({ items, locale, onItemClick }: OutlinePanelProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  if (items.length === 0) {
    return <p className="muted">{t(locale, "outlineEmpty")}</p>;
  }
  const tree = buildOutlineTree(items);
  const toggle = (path: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };
  return (
    <ul className="outline-tree">
      {tree.map((node, index) => (
        <OutlineBranch
          key={String(index)}
          node={node}
          path={String(index)}
          locale={locale}
          collapsed={collapsed}
          onToggle={toggle}
          onItemClick={onItemClick}
        />
      ))}
    </ul>
  );
}
