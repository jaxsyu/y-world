import { useState } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";

interface StatusBannerProps {
  locale: Locale;
  kind: "conflict" | "failed";
  note?: string | null;
  onReload: () => void;
  onSaveAs: () => void;
  onKeep: () => void;
  onRetry: () => void;
}

export function StatusBanner({
  locale,
  kind,
  note,
  onReload,
  onSaveAs,
  onKeep,
  onRetry,
}: StatusBannerProps) {
  const [confirmReload, setConfirmReload] = useState(false);

  return (
    <div
      className={kind === "failed" ? "shell-banner is-danger" : "shell-banner"}
      role="status"
    >
      <p className="shell-banner-text">
        {confirmReload
          ? t(locale, "reloadConfirm")
          : kind === "conflict"
            ? t(locale, "conflictBanner")
            : t(locale, "saveFailedBanner")}
        {note ? ` ${note}` : ""}
      </p>
      <div className="shell-banner-actions">
        {confirmReload ? (
          <>
            <button type="button" onClick={onReload}>
              {t(locale, "reloadConfirmAction")}
            </button>
            <button type="button" onClick={() => setConfirmReload(false)}>
              {t(locale, "cancel")}
            </button>
          </>
        ) : kind === "conflict" ? (
          <>
            <button type="button" onClick={() => setConfirmReload(true)}>
              {t(locale, "reload")}
            </button>
            <button type="button" onClick={onSaveAs}>
              {t(locale, "saveAs")}
            </button>
            <button type="button" onClick={onKeep}>
              {t(locale, "keepEditing")}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onRetry}>
              {t(locale, "retrySave")}
            </button>
            <button type="button" onClick={onKeep}>
              {t(locale, "keepEditing")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
