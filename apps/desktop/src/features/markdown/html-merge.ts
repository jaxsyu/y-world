import { $remark } from "@milkdown/kit/utils";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: unknown;
}

const MERGE_TAGS = new Set(["audio", "video", "table"]);

const OPEN_TAG = /^<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?>/;

export function joinSplitHtml(tree: MdNode) {
  if (!tree.children) {
    return;
  }
  tree.children = mergeSiblings(tree.children);
  for (const child of tree.children) {
    joinSplitHtml(child);
  }
}

function mergeSiblings(children: MdNode[]): MdNode[] {
  const next: MdNode[] = [];
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    const tag = splitOpenTag(child);
    if (!tag) {
      next.push(child);
      continue;
    }
    const end = findClose(children, index, tag);
    if (end < index) {
      next.push(child);
      continue;
    }
    const parts: string[] = [];
    let blocked = false;
    for (let cursor = index; cursor <= end; cursor += 1) {
      const part = pieceText(children[cursor]);
      if (part == null) {
        blocked = true;
        break;
      }
      parts.push(part);
    }
    const value = parts.join("");
    if (blocked || !new RegExp(`</${tag}\\s*>`, "i").test(value)) {
      next.push(child);
      continue;
    }
    next.push({
      type: "html",
      value,
      position: children[index].position ?? children[end].position,
    });
    index = end;
  }
  return next;
}

function splitOpenTag(node: MdNode): string | null {
  if (node.type !== "html" || !node.value) {
    return null;
  }
  const trimmed = node.value.trim();
  const match = OPEN_TAG.exec(trimmed);
  if (!match) {
    return null;
  }
  const tag = match[1].toLowerCase();
  if (!MERGE_TAGS.has(tag) || trimmed !== match[0]) {
    return null;
  }
  if (trimmed.endsWith("/>") || new RegExp(`</${tag}\\s*>`, "i").test(trimmed)) {
    return null;
  }
  return tag;
}

function findClose(children: MdNode[], start: number, tag: string): number {
  const openRe = new RegExp(`<${tag}\\b`, "gi");
  const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 0;
  for (let index = start; index < children.length; index += 1) {
    const value = pieceText(children[index]);
    if (value == null) {
      return -1;
    }
    const opens = value.match(openRe)?.length ?? 0;
    const closes = value.match(closeRe)?.length ?? 0;
    depth += opens - closes;
    if (index > start && depth <= 0) {
      return index;
    }
  }
  return -1;
}

function pieceText(node: MdNode): string | null {
  if (node.type === "html" || node.type === "text") {
    return node.value ?? "";
  }
  if (node.type === "break") {
    return "\n";
  }
  return null;
}

export const htmlMergePlugin = $remark("yworldHtmlMerge", () => () => (tree) => {
  joinSplitHtml(tree as MdNode);
});
