import { PageView } from "@embedpdf/react/page-view";
import { RenderLayer } from "@embedpdf/react/render";
import { usePageList } from "@embedpdf/react/runtime";
import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";

interface PdfThumbnailsProps {
  locale: Locale;
  onPageSelect?: (pageIndex: number) => void;
}

export function PdfThumbnails({ locale, onPageSelect }: PdfThumbnailsProps) {
  const pages = usePageList();

  if (pages.length === 0) {
    return null;
  }

  return (
    <div className="pdf-thumbnails" aria-label={t(locale, "pdfThumbnails")}>
      {pages.map((page, index) => (
        <button
          key={`page-${index}-${String(page.ref)}`}
          type="button"
          className="pdf-thumb-btn"
          onClick={() => onPageSelect?.(index)}
        >
          <PageView page={page.ref} width={72}>
            <RenderLayer />
          </PageView>
          <span>{index + 1}</span>
        </button>
      ))}
    </div>
  );
}