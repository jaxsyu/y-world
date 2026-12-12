export const MARKDOWN_SYNC_ORIGIN = "yworld-sync";

export interface MarkdownDirtyState {
  baseline: string;
  markdown: string;
  dirty: boolean;
}

export function isUserMarkdownEdit(
  origins: readonly (string | undefined)[] | undefined,
): boolean {
  if (!origins || origins.length === 0) {
    return true;
  }
  return origins.some((origin) => origin !== MARKDOWN_SYNC_ORIGIN);
}

export function isMarkdownDirty(baseline: string, markdown: string): boolean {
  return markdown !== baseline;
}

export function loadMarkdown(text: string): MarkdownDirtyState {
  return { baseline: text, markdown: text, dirty: false };
}

export function applyMarkdownUpdate(
  state: MarkdownDirtyState,
  markdown: string,
  origins?: readonly (string | undefined)[],
): MarkdownDirtyState {
  if (!isUserMarkdownEdit(origins)) {
    return { baseline: markdown, markdown, dirty: false };
  }
  return {
    baseline: state.baseline,
    markdown,
    dirty: isMarkdownDirty(state.baseline, markdown),
  };
}

export function noteSelection(state: MarkdownDirtyState): MarkdownDirtyState {
  return state;
}

export function markSaved(
  state: MarkdownDirtyState,
  ok: boolean,
): MarkdownDirtyState {
  if (!ok) {
    return { ...state, dirty: true };
  }
  return { baseline: state.markdown, markdown: state.markdown, dirty: false };
}
