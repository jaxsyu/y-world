export function splitFrontMatter(text: string): {
  frontMatter: string | null;
  body: string;
} {
  if (!text.startsWith("---")) {
    return { frontMatter: null, body: text };
  }
  const afterFirst = text.indexOf("\n");
  if (afterFirst === -1) {
    return { frontMatter: null, body: text };
  }
  const closing = text.indexOf("\n---\n", afterFirst + 1);
  if (closing === -1) {
    return { frontMatter: null, body: text };
  }
  const frontMatter = text.slice(afterFirst + 1, closing);
  const body = text.slice(closing + "\n---\n".length);
  return { frontMatter, body };
}

export function joinFrontMatter(
  frontMatter: string | null,
  body: string,
): string {
  if (!frontMatter?.trim()) {
    return body;
  }
  return `---\n${frontMatter.trim()}\n---\n${body}`;
}

export {
  markdownHeadingOffset,
  markdownOutlineFromBody,
  scanMarkdownHeadings,
} from "./markdown-outline";
