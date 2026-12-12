import { useEffect } from "react";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";

interface UnsavedCloseDialogProps {
  locale: Locale;
  displayName: string;
  busy: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export function UnsavedCloseDialog({
  locale,
  displayName,
  busy,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedCloseDialogProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onCancel]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal unsaved-close-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-close-title"
      >
        <h2 id="unsaved-close-title">{t(locale, "unsavedCloseTitle")}</h2>
        <p className="unsaved-close-name">{displayName}</p>
        <p className="unsaved-close-copy">{t(locale, "unsavedCloseMessage")}</p>
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            {t(locale, "unsavedCloseCancel")}
          </button>
          <button type="button" onClick={onDiscard} disabled={busy}>
            {t(locale, "unsavedCloseDiscard")}
          </button>
          <button
            type="button"
            className="is-primary"
            onClick={onSave}
            disabled={busy}
          >
            {t(locale, "unsavedCloseSave")}
          </button>
        </div>
      </div>
    </div>
  );
}
