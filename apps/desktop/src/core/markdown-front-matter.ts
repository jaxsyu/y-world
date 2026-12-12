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

interface MarkdownHeading {
  title: string;
  level: number;
  offset: number;
}

function fenceOpen(line: string): { char: string; len: number } | null {
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) {
    return null;
  }
  const marker = match[2];
  if (marker.startsWith("`") && match[3].includes("`")) {
    return null;
  }
  return { char: marker[0], len: marker.length };
}

function fenceClose(line: string, char: string, len: number): boolean {
  const match = /^( {0,3})(`+|~+)\s*$/.exec(line);
  if (!match) {
    return false;
  }
  return match[2][0] === char && match[2].length >= len;
}

/** ATX headings outside fenced code. Indented code (4+ spaces) is not a heading. */
export function scanMarkdownHeadings(body: string): MarkdownHeading[] {
  const items: MarkdownHeading[] = [];
  let offset = 0;
  let fence: { char: string; len: number } | null = null;
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/\r$/, "");
    if (fence) {
      if (fenceClose(line, fence.char, fence.len)) {
        fence = null;
      }
    } else {
      const opened = fenceOpen(line);
      if (opened) {
        fence = opened;
      } else {
        const match = /^( {0,3})(#{1,6})\s+(.+)$/.exec(line);
        if (match) {
          items.push({
            level: match[2].length,
            title: match[3].trim(),
            offset,
          });
        }
      }
    }
    offset += lines[i].length + 1;
  }
  return items;
}

export function markdownOutlineFromBody(body: string): {
  title: string;
  level: number;
  target: string;
}[] {
  return scanMarkdownHeadings(body).map((item, index) => ({
    level: item.level,
    title: item.title,
    target: String(index),
  }));
}

export function markdownHeadingOffset(body: string, index: number): number | null {
  const heading = scanMarkdownHeadings(body)[index];
  return heading ? heading.offset : null;
}