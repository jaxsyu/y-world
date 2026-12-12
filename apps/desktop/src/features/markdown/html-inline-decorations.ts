import { $prose } from "@milkdown/kit/utils";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { readInlineHtmlTag } from "@/features/markdown/html-policy";

interface OpenFrame {
  tag: string;
  pos: number;
  size: number;
  contentFrom: number;
  style: string;
  poison: boolean;
}

interface PairedHtml {
  openFrom: number;
  openTo: number;
  closeFrom: number;
  closeTo: number;
  contentFrom: number;
  contentTo: number;
  tag: string;
  style: string;
}

export function buildHtmlInlineDecorations(doc: ProseNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return;
    }
    collectPairs(node, pos, decorations);
  });
  decorations.sort((a, b) => a.from - b.from || a.to - b.to);
  return DecorationSet.create(doc, decorations);
}

export const htmlInlinePlugin = $prose(
  () =>
    new Plugin({
      props: {
        decorations(state) {
          return buildHtmlInlineDecorations(state.doc);
        },
      },
    }),
);

function collectPairs(
  parent: ProseNode,
  parentPos: number,
  decorations: Decoration[],
) {
  const stack: OpenFrame[] = [];
  const pairs: PairedHtml[] = [];
  parent.forEach((child, offset) => {
    const pos = parentPos + 1 + offset;
    if (child.type.name !== "html") {
      if (!child.isText) {
        poison(stack);
      }
      return;
    }
    const info = readInlineHtmlTag(String(child.attrs.value ?? ""));
    if (info?.role === "open") {
      stack.push({
        tag: info.tag,
        pos,
        size: child.nodeSize,
        contentFrom: pos + child.nodeSize,
        style: info.style,
        poison: false,
      });
      return;
    }
    if (info?.role === "close") {
      const top = stack.at(-1);
      if (!top || top.tag !== info.tag) {
        poison(stack);
        return;
      }
      stack.pop();
      if (!top.poison) {
        pairs.push({
          openFrom: top.pos,
          openTo: top.pos + top.size,
          closeFrom: pos,
          closeTo: pos + child.nodeSize,
          contentFrom: top.contentFrom,
          contentTo: pos,
          tag: top.tag,
          style: top.style,
        });
      }
      return;
    }
    if (info?.role === "unsafe") {
      poison(stack);
      return;
    }
    poison(stack);
  });

  for (const pair of pairs) {
    decorations.push(
      Decoration.node(pair.openFrom, pair.openTo, { class: "yw-html-tag" }),
      Decoration.node(pair.closeFrom, pair.closeTo, { class: "yw-html-tag" }),
    );
    decorateText(parent, parentPos, pair, decorations);
  }
}

function decorateText(
  parent: ProseNode,
  parentPos: number,
  pair: PairedHtml,
  decorations: Decoration[],
) {
  const attrs: { class: string; style?: string } = {
    class: `yw-html-${pair.tag}`,
  };
  if (pair.style) {
    attrs.style = pair.style;
  }
  parent.forEach((child, offset) => {
    if (!child.isText) {
      return;
    }
    const pos = parentPos + 1 + offset;
    const end = pos + child.nodeSize;
    const from = Math.max(pos, pair.contentFrom);
    const to = Math.min(end, pair.contentTo);
    if (from < to) {
      decorations.push(Decoration.inline(from, to, attrs));
    }
  });
}

function poison(stack: OpenFrame[]) {
  for (const frame of stack) {
    frame.poison = true;
  }
}
