const blocks =
  "p,li,blockquote,h1,h2,h3,h4,h5,h6,pre,td,th,div,summary,caption";
export const matchLimit = 1000;

export function clearMatches(root: HTMLElement) {
  const parents = new Set<Node>();
  for (const mark of root.querySelectorAll("mark[data-find]")) {
    if (mark.parentNode) parents.add(mark.parentNode);
    mark.replaceWith(...mark.childNodes);
  }
  parents.forEach((parent) => parent.normalize());
}

// Match within a reading block, then wrap the intersecting part of each text
// node separately. Moving the entire Range would break links and emphasis.
export function findMatches(root: HTMLElement, query: string) {
  clearMatches(root);
  const matches: HTMLElement[][] = [];
  let truncated = false;
  if (!query) return { matches, truncated };
  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "giu",
  );
  let group: { node: Text; offset: number }[] = [];
  let value = "";
  function flush() {
    let cursor = 0;
    const pieces: {
      node: Text;
      start: number;
      end: number;
      marks: HTMLElement[];
    }[] = [];
    for (const hit of value.matchAll(pattern)) {
      if (matches.length >= matchLimit) {
        truncated = true;
        break;
      }
      const marks: HTMLElement[] = [];
      matches.push(marks);
      const start = hit.index;
      const end = start + hit[0].length;
      while (cursor + 1 < group.length && group[cursor + 1].offset <= start)
        cursor++;
      for (let i = cursor; i < group.length && group[i].offset < end; i++) {
        const { node, offset } = group[i];
        pieces.push({
          node,
          start: Math.max(0, start - offset),
          end: Math.min(node.length, end - offset),
          marks,
        });
      }
    }
    for (const { node, start, end, marks } of pieces.reverse()) {
      const mark = document.createElement("mark");
      mark.dataset.find = "";
      node.splitText(end);
      const text = node.splitText(start);
      text.replaceWith(mark);
      mark.append(text);
      marks.unshift(mark);
    }
    group = [];
    value = "";
  }
  let block: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (!truncated && walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    // KaTeX repeats a formula in MathML, TeX annotations and visual spans.
    // Don't mark those internals or join prose across the missing formula.
    if (parent?.closest(".katex")) {
      if (value) flush();
      continue;
    }
    if (
      !node.length ||
      parent?.closest(
        "button:not(.inline-math),iframe,.diagram figcaption,[hidden]",
      )
    )
      continue;
    const next = parent?.closest(blocks) ?? null;
    if (block !== next) flush();
    block = next;
    group.push({ node, offset: value.length });
    value += node.data;
  }
  if (!truncated) flush();
  return { matches, truncated };
}
