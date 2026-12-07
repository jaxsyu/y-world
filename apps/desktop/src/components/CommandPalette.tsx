import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";

export interface CommandAction {
  id: string;
  label: string;
  run: () => void;
  disabled?: boolean;
}

interface CommandPaletteProps {
  locale: Locale;
  open: boolean;
  actions: CommandAction[];
  onClose: () => void;
}

export function CommandPalette({
  locale,
  open,
  actions,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return actions;
    }
    return actions.filter((a) => a.label.toLowerCase().includes(q));
  }, [actions, query]);

  if (!open) {
    return null;
  }

  const selected = filtered.length === 0 ? 0 : index % filtered.length;

  return (
    <div className="modal-backdrop palette-backdrop" role="presentation" onClick={onClose}>
      <div
        className="command-palette"
        role="dialog"
        aria-label={t(locale, "commandPalette")}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder={t(locale, "commandPalettePlaceholder")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((current) =>
                filtered.length === 0 ? 0 : (current + 1) % filtered.length,
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((current) =>
                filtered.length === 0
                  ? 0
                  : (current - 1 + filtered.length) % filtered.length,
              );
            } else if (e.key === "Enter") {
              const action = filtered[index % filtered.length];
              if (!action || action.disabled) {
                return;
              }
              e.preventDefault();
              action.run();
              onClose();
            }
          }}
        />
        <ul className="command-list">
          {filtered.map((action, actionIndex) => {
            const showSoon =
              action.disabled &&
              (actionIndex === 0 || !filtered[actionIndex - 1]?.disabled);
            return (
              <li key={action.id}>
                {showSoon ? (
                  <p className="command-soon-label">{t(locale, "comingSoon")}</p>
                ) : null}
                <button
                  type="button"
                  className={
                    action.disabled
                      ? "is-soon"
                      : actionIndex === selected
                        ? "is-selected"
                        : ""
                  }
                  aria-disabled={action.disabled}
                  onMouseEnter={() => setIndex(actionIndex)}
                  onClick={() => {
                    if (action.disabled) {
                      return;
                    }
                    action.run();
                    onClose();
                  }}
                >
                  {action.label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}