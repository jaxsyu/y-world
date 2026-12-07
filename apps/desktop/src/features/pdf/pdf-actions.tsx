import { useDocuments, useActiveDocumentId } from "@embedpdf/react/runtime";
import { useState } from "react";

interface PdfExportCopyButtonProps {
  label: string;
  onBytes: (bytes: Uint8Array) => void | Promise<void>;
}

export function PdfExportCopyButton({ label, onBytes }: PdfExportCopyButtonProps) {
  const activeId = useActiveDocumentId();
  const documents = useDocuments();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      disabled={!activeId || busy}
      onClick={() =>
        void (async () => {
          if (!activeId) {
            return;
          }
          setBusy(true);
          try {
            const bytes = await documents.download(activeId, { mode: "incremental" });
            await onBytes(bytes);
          } catch (e) {
            window.alert(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        })()
      }
    >
      {busy ? "…" : label}
    </button>
  );
}

export function PdfPrintButton({
  label,
  disabled,
  onPrint,
}: {
  label: string;
  disabled?: boolean;
  onPrint: () => void;
}) {
  return (
    <button type="button" disabled={disabled} onClick={onPrint}>
      {label}
    </button>
  );
}