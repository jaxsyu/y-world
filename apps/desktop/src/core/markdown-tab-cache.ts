import { decodeMarkdownBytes } from "@/core/markdown-encoding";
import { splitFrontMatter } from "@/core/markdown-front-matter";

/** In-memory markdown edit state per tab (survives tab switches). */
export interface MarkdownTabState {
  body: string;
  frontMatter: string | null;
  baselineSerialized: string;
}

const cache = new Map<string, MarkdownTabState>();

export function getMarkdownTabState(fileId: string): MarkdownTabState | undefined {
  return cache.get(fileId);
}

export function setMarkdownTabState(
  fileId: string,
  state: MarkdownTabState,
): void {
  cache.set(fileId, state);
}

export function dropMarkdownTabState(fileId: string): void {
  cache.delete(fileId);
}

/** After recovery save, align in-memory tab state with snapshot bytes. */
export function seedMarkdownTabFromBytes(
  fileId: string,
  bytes: Uint8Array,
): boolean {
  const decoded = decodeMarkdownBytes(bytes);
  if (!decoded.ok) {
    return false;
  }
  const split = splitFrontMatter(decoded.text);
  setMarkdownTabState(fileId, {
    body: split.body,
    frontMatter: split.frontMatter,
    baselineSerialized: decoded.text,
  });
  return true;
}