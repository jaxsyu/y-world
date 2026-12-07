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

export function markdownOutlineFromBody(body: string): {
  title: string;
  level: number;
  target: string;
}[] {
  const items: { title: string; level: number; target: string }[] = [];
  for (const line of body.split("\n")) {
    const match = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (match) {
      items.push({
        level: match[1].length,
        title: match[2].trim(),
        target: String(items.length),
      });
    }
  }
  return items;
}