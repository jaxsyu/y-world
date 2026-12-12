import { $prose } from "@milkdown/kit/utils";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

export function footnoteTooltipDecorations(doc: ProseNode): DecorationSet {
  const bodies = new Map<string, string>();
  doc.descendants((node) => {
    if (node.type.name === "footnote_definition") {
      const label = String(node.attrs.label ?? "");
      const text = node.textContent.replace(/\s+/g, " ").trim();
      if (label && text) {
        bodies.set(label, text);
      }
    }
  });
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "footnote_reference") {
      return;
    }
    const text = bodies.get(String(node.attrs.label ?? ""));
    if (!text) {
      return;
    }
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: "yw-footnote-ref",
        "data-footnote": text,
      }),
    );
  });
  return DecorationSet.create(doc, decorations);
}

export const footnoteTooltipPlugin = $prose(
  () =>
    new Plugin({
      props: {
        decorations(state) {
          return footnoteTooltipDecorations(state.doc);
        },
      },
    }),
);
