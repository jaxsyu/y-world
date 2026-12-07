/**
 * DOCX edit whitelist — must stay aligned with docs/DOCX_REGRESSION.md.
 */
export const DOCX_EDIT_WHITELIST = {
  plainText: true,
  paragraphStyles: true,
  lists: true,
  tables: true,
  images: true,
} as const;

/** When false, all DOCX tabs stay in SuperDoc viewing mode. */
export const DOCX_DEFAULT_EDITING_ENABLED =
  DOCX_EDIT_WHITELIST.plainText &&
  DOCX_EDIT_WHITELIST.paragraphStyles &&
  DOCX_EDIT_WHITELIST.lists &&
  DOCX_EDIT_WHITELIST.tables &&
  DOCX_EDIT_WHITELIST.images;

/** Basenames that should open read-only until unsupported UX is verified. */
const FORCE_READONLY_BASENAMES = new Set([
  "docx-unsupported-hint.docx",
]);

export function shouldForceReadOnlyDocx(displayName: string): boolean {
  const base = displayName.split(/[/\\]/).pop()?.toLowerCase() ?? "";
  return FORCE_READONLY_BASENAMES.has(base);
}

export function isDocxEditingAllowed(displayName: string): boolean {
  if (!DOCX_DEFAULT_EDITING_ENABLED) {
    return false;
  }
  return !shouldForceReadOnlyDocx(displayName);
}

export function docxCapabilityFlags(displayName: string): {
  canEditText: boolean;
  canExport: boolean;
} {
  const editing = isDocxEditingAllowed(displayName);
  return {
    canEditText: editing,
    canExport: true,
  };
}