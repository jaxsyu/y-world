import { $remark } from "@milkdown/kit/utils";

interface MdPoint {
  line: number;
  column: number;
  offset: number;
}

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: MdPoint; end: MdPoint };
}

interface DetachedPiece {
  from: number;
  to: number;
  id?: string;
}

interface DetachedRecord {
  detached: DetachedPiece[];
}

const DATA_KEY = "milkdownDetachedSource";
const LINK_DEFINITION = /^\[(?!\^)[^\r\n\]]+\]:/;

export function isVisibleLinkDefinition(value: string): boolean {
  return LINK_DEFINITION.test(value.trim());
}

export function restoreLinkDefinitions(tree: MdNode, source: string) {
  const data = (tree as MdNode & { data?: Record<string, DetachedRecord> }).data;
  const record = data?.[DATA_KEY];
  if (!record?.detached.length || !source) {
    return;
  }
  const children = tree.children ?? [];
  const kept: DetachedPiece[] = [];
  const added: MdNode[] = [];
  for (const piece of record.detached) {
    const raw = source.slice(piece.from, piece.to);
    if (!isVisibleLinkDefinition(raw) || !fitsGap(children, piece.from, piece.to)) {
      kept.push(piece);
      continue;
    }
    added.push({
      type: "paragraph",
      position: {
        start: { line: 1, column: 1, offset: piece.from },
        end: { line: 1, column: 1, offset: piece.to },
      },
      children: [{ type: "html", value: raw }],
    });
  }
  record.detached = kept;
  if (!added.length) {
    return;
  }
  tree.children = [...children, ...added].sort((left, right) => {
    const leftAt = left.position?.start.offset;
    const rightAt = right.position?.start.offset;
    if (leftAt == null || rightAt == null) {
      return 0;
    }
    return leftAt - rightAt;
  });
}

function fitsGap(children: MdNode[], from: number, to: number): boolean {
  if (from < 0 || to < from) {
    return false;
  }
  for (const child of children) {
    const start = child.position?.start.offset;
    const end = child.position?.end.offset;
    if (start == null || end == null) {
      continue;
    }
    if (to <= start || from >= end) {
      continue;
    }
    return false;
  }
  return true;
}

export const linkDefinitionPlugin = $remark(
  "yworldLinkDefinition",
  () => () => (tree, file) => {
    const source = typeof file.value === "string" ? file.value : "";
    restoreLinkDefinitions(tree as MdNode, source);
  },
);
