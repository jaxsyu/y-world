import { describe, expect, it } from "vitest";
import { buildOutlineTree } from "./outline-tree";

describe("buildOutlineTree", () => {
  it("nests deeper headings under the previous shallower one", () => {
    const tree = buildOutlineTree([
      { title: "A", level: 1 },
      { title: "A1", level: 2 },
      { title: "A2", level: 3 },
      { title: "B", level: 1 },
      { title: "B1", level: 2 },
    ]);
    expect(tree.map((node) => node.item.title)).toEqual(["A", "B"]);
    expect(tree[0].children.map((node) => node.item.title)).toEqual(["A1"]);
    expect(tree[0].children[0].children.map((node) => node.item.title)).toEqual([
      "A2",
    ]);
    expect(tree[1].children.map((node) => node.item.title)).toEqual(["B1"]);
  });
});