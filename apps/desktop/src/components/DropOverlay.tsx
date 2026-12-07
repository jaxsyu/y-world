import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";

export function DropOverlay({ locale }: { locale: Locale }) {
  return (
    <div className="shell-drop" role="status">
      {t(locale, "dropToOpen")}
    </div>
  );
}
