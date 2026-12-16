import { useState, type ReactNode } from "react";

interface PdfExportButtonProps {
  onSave: () => Promise<boolean>;
  label: string;
  icon?: ReactNode;
}

export function PdfExportButton({ onSave, label, icon }: PdfExportButtonProps) {
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    setBusy(true);
    try {
      await onSave();
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={icon ? "pdf-tool" : undefined}
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={() => void handleSave()}
    >
      {busy ? "…" : (icon ?? label)}
    </button>
  );
}
