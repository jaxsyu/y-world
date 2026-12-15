import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

export const markdownParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .freeze();
export type MarkdownTree = ReturnType<typeof markdownParser.parse>;
export type MarkdownNode = MarkdownTree["children"][number];

interface MarkdownHeading {
  target: string;
  title: string;
  level: number;
  offset: number;
  /** Rendered headings also include Setext and nested headings outside our ATX range. */
  domIndex: number;
}

// Keep source labels (including inline markup and closing hashes) and line offsets.
export function scanMarkdownHeadings(
  body: string,
  tree = markdownParser.parse(body),
) {
  const headings: MarkdownHeading[] = [];
  const lines = body.split("\n");
  let domIndex = 0;
  function visit(node: MarkdownNode) {
    if (node.type === "footnoteDefinition") return;
    if (node.type === "heading") {
      const index = domIndex++;
      const start = node.position?.start;
      if (start?.offset == null) return;
      const line = lines[start.line - 1]?.replace(/\r$/, "");
      const match = /^( {0,3})(#{1,6})\s+(.+)$/.exec(line);
      if (match && start.column === match[1].length + 1) {
        headings.push({
          target: String(headings.length),
          level: node.depth,
          title: match[3].trim(),
          offset: start.offset - start.column + 1,
          domIndex: index,
        });
      }
    } else if ("children" in node) {
      node.children.forEach(visit);
    }
  }
  tree.children.forEach(visit);
  return headings;
}

export function markdownOutlineFromBody(body: string, tree?: MarkdownTree) {
  return scanMarkdownHeadings(body, tree).map(({ level, title, target }) => ({
    level,
    title,
    target,
  }));
}

export function markdownHeadingOffset(
  body: string,
  index: number,
): number | null {
  return scanMarkdownHeadings(body)[index]?.offset ?? null;
}
