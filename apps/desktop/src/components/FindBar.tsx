import type { Ref } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { FindCount } from "@/core/find-controller";

interface FindBarProps {
  locale: Locale;
  unsupported: boolean;
  query: string;
  count: FindCount | null;
  inputRef: Ref<HTMLInputElement>;
  onQuery: (query: string) => void;
  onClose: () => void;
  onNext: () => void;
  onPrevious: () => void;
}

export function FindBar({
  locale,
  unsupported,
  query,
  count,
  inputRef,
  onQuery,
  onClose,
  onNext,
  onPrevious,
}: FindBarProps) {
  const countLabel =
    count == null
      ? null
      : count.total === 0
        ? t(locale, "findNoMatch")
        : `${count.current} / ${count.total}`;

  return (
    <div className="shell-find" role="search">
      {unsupported ? (
        <p className="shell-find-note">{t(locale, "findUnsupported")}</p>
      ) : (
        <>
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label={t(locale, "find")}
            placeholder={t(locale, "find")}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.shiftKey) {
                event.preventDefault();
                onPrevious();
              } else if (event.key === "Enter") {
                event.preventDefault();
                onNext();
              }
            }}
          />
          {countLabel ? (
            <span className="shell-find-count">{countLabel}</span>
          ) : null}
          <button type="button" onClick={onPrevious} aria-label={t(locale, "findPrevious")}>
            ↑
          </button>
          <button type="button" onClick={onNext} aria-label={t(locale, "findNext")}>
            ↓
          </button>
        </>
      )}
      <button type="button" onClick={onClose} aria-label={t(locale, "cancel")}>
        ×
      </button>
    </div>
  );
}
