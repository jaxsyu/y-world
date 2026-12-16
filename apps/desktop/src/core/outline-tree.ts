import type { OutlineItem } from "./document-engine";

export interface OutlineNode<T extends OutlineItem = OutlineItem> {
  item: T;
  children: OutlineNode<T>[];
}

/** Nest a flat heading list. A heading owns following items of a deeper level. */
export function buildOutlineTree<T extends OutlineItem>(items: T[]): OutlineNode<T>[] {
  const roots: OutlineNode<T>[] = [];
  const stack: OutlineNode<T>[] = [];
  for (const item of items) {
    const node: OutlineNode<T> = { item, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].item.level >= item.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }
  return roots;
}
