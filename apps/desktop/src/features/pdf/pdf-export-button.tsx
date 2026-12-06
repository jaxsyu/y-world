import { useActiveDocumentId } from "@embedpdf/react/runtime";

interface PdfExportButtonProps {
  onBytes?: (bytes: Uint8Array) => void;
}

/**
 * M0: EmbedPDF v3 document export API is wired in a follow-up once the
 * document-manager command surface is confirmed. The button marks the UX hook.
 */
export function PdfExportButton({ onBytes }: PdfExportButtonProps) {
  const activeId = useActiveDocumentId();

  return (
    <button
      type="button"
      disabled={!activeId || !onBytes}
      title="见 docs/M0_SIGNOFF.md — 批注后用 EmbedPDF 导出增量 PDF 再经 Rust 保存"
      onClick={() => {
        window.alert(
          "M0：请按 M0_SIGNOFF 手册完成 EmbedPDF 增量导出与外部阅读器批注验证；UI 写盘命令将在确认 export API 后接通。",
        );
      }}
    >
      增量保存到磁盘（经 Rust）
    </button>
  );
}