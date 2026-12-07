import { useDocuments, useActiveDocumentId } from "@embedpdf/react/runtime";
import { useState, type ReactNode } from "react";

interface PdfExportCopyButtonProps {
  label: string;
  onBytes: (bytes: Uint8Array) => void | Promise<void>;
  icon?: ReactNode;
}

export function PdfExportCopyButton({
  label,
  onBytes,
  icon,
}: PdfExportCopyButtonProps) {
  const activeId = useActiveDocumentId();
  const documents = useDocuments();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      className={icon ? "pdf-tool" : undefined}
      aria-label={label}
      title={label}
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
      {busy ? "…" : icon ?? label}
    </button>
  );
}

export function PdfPrintButton({
  label,
  disabled,
  onPrint,
  icon,
}: {
  label: string;
  disabled?: boolean;
  onPrint: () => void;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={icon ? "pdf-tool" : undefined}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onPrint}
    >
      {icon ?? label}
    </button>
  );
}