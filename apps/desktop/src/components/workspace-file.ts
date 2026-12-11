import type { Locale } from "@/app/i18n";
import { t } from "@/app/i18n";
import type { TabState } from "@/app/store";
import type { OpenedFile } from "@/core/document-engine";
import { recentGroup } from "@/core/recent-groups";

export function formatMark(format: OpenedFile["format"]): string {
  switch (format) {
    case "markdown":
      return "M";
    case "docx":
      return "D";
    case "pdf":
      return "P";
    default:
      return "?";
  }
}

export function formatDocLabel(
  locale: Locale,
  format: OpenedFile["format"],
): string {
  switch (format) {
    case "markdown":
      return t(locale, "formatMarkdownDoc");
    case "docx":
      return t(locale, "formatWordDoc");
    case "pdf":
      return t(locale, "formatPdfDoc");
    default:
      return t(locale, "unsupportedBadge");
  }
}

export type SaveKind = "saved" | "dirty" | "saving" | "danger" | "muted";

export function headerSaveStatus(
  locale: Locale,
  tab: TabState | null,
): { label: string; kind: SaveKind } | null {
  if (!tab) {
    return null;
  }
  if (tab.status === "saving") {
    return { label: t(locale, "saving"), kind: "saving" };
  }
  if (tab.status === "conflict") {
    return { label: t(locale, "conflict"), kind: "danger" };
  }
  if (tab.status === "error") {
    return { label: t(locale, "saveFailed"), kind: "danger" };
  }
  if (
    tab.status === "loading" ||
    tab.status === "recovering" ||
    tab.status === "closing"
  ) {
    return { label: t(locale, "loading"), kind: "muted" };
  }
  if (tab.dirty || tab.status === "dirty") {
    return { label: t(locale, "dirty"), kind: "dirty" };
  }
  return { label: t(locale, "saved"), kind: "saved" };
}

export function openFileMeta(
  locale: Locale,
  tab: TabState | undefined,
): string {
  if (!tab) {
    return t(locale, "openedClean");
  }
  if (tab.status === "saving") {
    return t(locale, "saving");
  }
  if (tab.status === "conflict") {
    return t(locale, "conflict");
  }
  if (tab.status === "error") {
    return t(locale, "saveFailed");
  }
  if (
    tab.status === "loading" ||
    tab.status === "recovering" ||
    tab.status === "closing"
  ) {
    return t(locale, "loading");
  }
  if (tab.dirty || tab.status === "dirty") {
    return t(locale, "dirty");
  }
  return t(locale, "openedClean");
}

export function recentWhen(
  locale: Locale,
  openedAtUnix: number,
  now = new Date(),
): string {
  const opened = new Date(openedAtUnix * 1000);
  const group = recentGroup(openedAtUnix, now, locale === "en" ? 0 : 1);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(opened);
  if (group === "today") {
    return time;
  }
  if (group === "week") {
    const day = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
      opened,
    );
    return `${day} ${time}`;
  }
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
  }).format(opened);
}

export function matchesQuery(query: string, name: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return name.toLowerCase().includes(needle);
}
