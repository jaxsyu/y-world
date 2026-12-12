import { $remark } from "@milkdown/kit/utils";

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  title?: string | null;
  children?: MdNode[];
  position?: unknown;
}

const LOOSE_IMAGE = /!\[([^\]]*)\]\(([^)\n]*\s[^)\n]*)\)/g;

function splitLooseImages(node: MdNode) {
  if (!node.children) {
    return;
  }
  const next: MdNode[] = [];
  for (const child of node.children) {
    if (
      child.type !== "text" ||
      !child.value ||
      !LOOSE_IMAGE.test(child.value)
    ) {
      LOOSE_IMAGE.lastIndex = 0;
      splitLooseImages(child);
      next.push(child);
      continue;
    }
    LOOSE_IMAGE.lastIndex = 0;
    const value = child.value;
    let cursor = 0;
    for (const match of value.matchAll(LOOSE_IMAGE)) {
      const index = match.index ?? 0;
      if (index > cursor) {
        next.push({ type: "text", value: value.slice(cursor, index) });
      }
      next.push({
        type: "image",
        alt: match[1],
        url: match[2],
        title: null,
        position: child.position,
      });
      cursor = index + match[0].length;
    }
    if (cursor < value.length) {
      next.push({ type: "text", value: value.slice(cursor) });
    }
  }
  node.children = next;
  for (const child of next) {
    splitLooseImages(child);
  }
}

function remarkLooseImage() {
  return (tree: unknown) => {
    splitLooseImages(tree as MdNode);
  };
}

export const looseImagePlugin = $remark(
  "yworldLooseImage",
  () => remarkLooseImage,
);
