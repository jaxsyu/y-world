import { useDocuments } from "@embedpdf/react/runtime";
import { useActiveDocumentId } from "@embedpdf/react/runtime";
import { useState, type ReactNode } from "react";

interface PdfExportButtonProps {
  onBytes?: (bytes: Uint8Array) => void;
  label: string;
  icon?: ReactNode;
}

export function PdfExportButton({ onBytes, label, icon }: PdfExportButtonProps) {
  const documents = useDocuments();
  const activeId = useActiveDocumentId();
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    if (!activeId || !onBytes) {
      return;
    }
    setBusy(true);
    try {
      const bytes = await documents.download(activeId, { mode: "incremental" });
      onBytes(bytes);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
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
      disabled={!activeId || !onBytes || busy}
      onClick={() => void handleSave()}
    >
      {busy ? "…" : icon ?? label}
    </button>
  );
}