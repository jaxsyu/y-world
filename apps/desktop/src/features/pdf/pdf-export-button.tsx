import { useDocuments } from "@embedpdf/react/runtime";
import { useActiveDocumentId } from "@embedpdf/react/runtime";
import { useState } from "react";

interface PdfExportButtonProps {
  onBytes?: (bytes: Uint8Array) => void;
  label: string;
}

export function PdfExportButton({ onBytes, label }: PdfExportButtonProps) {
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
      disabled={!activeId || !onBytes || busy}
      onClick={() => void handleSave()}
    >
      {busy ? "保存中…" : label}
    </button>
  );
}