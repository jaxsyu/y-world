import type { MarkdownNode } from "@/core/markdown-outline";

type Paragraph = Extract<MarkdownNode, { type: "paragraph" }>;
type Inline = Paragraph["children"][number];
type Dollar = { offset: number; length: number; block: boolean };
type Part = Inline | Dollar;

function formula(value: string): MarkdownNode {
  return { type: "code", lang: "math", value };
}

// Only text nodes can supply delimiters. Keep remark's decoded text on either
// side, but take the formula verbatim from the original Markdown offsets.
function tokens(node: Inline, body: string): Part[] {
  const start = node.position?.start.offset;
  if (node.type !== "text" || start == null || !node.value.includes("$"))
    return [node];
  const raw = body.slice(start, node.position?.end.offset);
  const parts: Part[] = [];
  let cursor = 0;
  let search = 0;
  for (const hit of raw.matchAll(/\$+/g)) {
    const length = hit[0].length;
    const at = node.value.indexOf("$", search);
    if (at < 0) return [node];
    search = at + length;
    let slash = hit.index;
    while (raw[slash - 1] === "\\") slash--;
    if ((hit.index - slash) % 2 || length > 2) continue;
    const offset = start + hit.index;
    const block =
      length === 2 &&
      /(?:^|\n) {0,3}$/.test(body.slice(Math.max(0, offset - 4), offset)) &&
      /^[ \t]*(?:\r?\n|$)/.test(body.slice(offset + 2));
    if (cursor < at)
      parts.push({ type: "text", value: node.value.slice(cursor, at) });
    parts.push({ offset, length, block });
    cursor = search;
  }
  // A character reference can introduce an extra dollar in decoded text.
  if (!parts.length || node.value.includes("$", search)) return [node];
  if (cursor < node.value.length)
    parts.push({ type: "text", value: node.value.slice(cursor) });
  return parts;
}

function inline(parts: Part[], body: string): Inline[] {
  const out: Inline[] = [];
  let open: (Dollar & { index: number }) | undefined;
  for (const part of parts) {
    if ("type" in part) {
      if (
        part.type === "inlineCode" ||
        part.type === "html" ||
        part.data?.hName
      )
        open = undefined;
      out.push(part);
      continue;
    }
    const { offset, length, block } = part;
    if (open && !block && open.length === length) {
      const end = offset + length;
      const value = body.slice(open.offset, end);
      if (
        (length === 2 ||
          (!/\s/.test(body[open.offset + 1]) &&
            !/\s/.test(body[offset - 1]) &&
            !/\d/.test(body[end] ?? ""))) &&
        value.slice(length, -length).trim()
      ) {
        out.length = open.index;
        out.push({
          type: "text",
          value: "",
          data: {
            hName: "span",
            hProperties: { dataMath: true },
            hChildren: [{ type: "text", value }],
          },
        });
        open = undefined;
        continue;
      }
      open = undefined;
    } else if (!block) {
      open = { ...part, index: out.length };
    } else open = undefined;
    out.push({ type: "text", value: "$".repeat(length) });
  }
  return out;
}

export function inlineMath(nodes: Inline[], body: string) {
  return inline(
    nodes.flatMap((child) => tokens(child, body)),
    body,
  );
}

// A display fence may interrupt a paragraph or span several blank lines.
// Do not cross structural blocks (notably headings, HTML and fenced code).
export function prepareMath(nodes: MarkdownNode[], body: string) {
  const out: MarkdownNode[] = [];
  let open: { offset: number; index: number } | undefined;
  for (const node of nodes) {
    if (node.type !== "paragraph") {
      open = undefined;
      out.push(node);
      continue;
    }
    const raw = body.slice(
      node.position?.start.offset,
      node.position?.end.offset,
    );
    if (/^\\\[[\s\S]+\\\]\s*$/.test(raw)) {
      open = undefined;
      out.push(formula(raw));
      continue;
    }
    if (!raw.includes("$")) {
      out.push(node);
      continue;
    }
    const parts = node.children.flatMap((child) => tokens(child, body));
    let start = 0;
    function emit(end: number) {
      const children = inline(parts.slice(start, end), body);
      if (
        !children.length ||
        children.every(
          (child) =>
            child.type === "text" && !child.data && !child.value.trim(),
        )
      )
        return;
      const only =
        children.length === 1 && children[0].data?.hProperties?.dataMath
          ? children[0].data.hChildren?.[0]
          : null;
      if (only?.type === "text") out.push(formula(only.value));
      else out.push({ type: "paragraph", children });
    }
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if ("type" in part || !part.block) continue;
      if (!open) {
        emit(i);
        open = { offset: part.offset, index: out.length };
        start = i;
      } else {
        const value = body.slice(open.offset, part.offset + 2);
        if (value.slice(2, -2).trim()) {
          out.length = open.index;
          out.push(formula(value));
          start = i + 1;
        }
        open = undefined;
      }
    }
    emit(parts.length);
  }
  return out;
}
