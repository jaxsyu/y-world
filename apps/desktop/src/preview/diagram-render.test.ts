// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { checkDiagram, diagramImage, drawDiagram } from "./diagram-render";
import mermaid from "mermaid";

vi.mock("mermaid", () => ({
  default: { initialize: vi.fn(), render: vi.fn() },
}));

const svg = (inside: string) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80">' +
  inside +
  "</svg>";

it.each([
  '%%{init: {"securityLevel":"loose"}}%%\nflowchart TD',
  "---\nconfig:\n  themeCSS: x\n---\ngraph LR",
  "flowchart LR;click A callback",
  'flowchart LR\nA@{ img: "./image.png" }',
  'graph LR\nA["<img src=x>"]',
  "graph LR\nstyle A fill:url(./image.png)",
  'sequenceDiagram\nlinks A: {"docs":"file:///tmp/doc"}',
  'graph TD\nA["#60;img src=x#62;"]',
  'graph LR\nA["![img](./image.png)"]',
])(
  "rejects configuration, interaction and resources before rendering %#",
  (source) => {
    expect(() => checkDiagram(source)).toThrow();
  },
);

it("bounds source size and preserves common diagram syntax", () => {
  expect(() => checkDiagram("x".repeat(50001))).toThrow();
  expect(() => checkDiagram("a\n".repeat(1001))).toThrow();
  for (const source of [
    "graph LR; A-->B",
    "sequenceDiagram\nA->>B: ok",
    "classDiagram\nA <|-- B",
  ])
    expect(() => checkDiagram(source)).not.toThrow();
});

it.each([
  "<script>bad()</script>",
  '<rect onload="bad()"/>',
  "<foreignObject><div>bad</div></foreignObject>",
  '<use href="file:///tmp/test.svg"/>',
  '<a href="#x"><text>link</text></a>',
  "<style>rect { fill:url(//example.invalid) }</style>",
  '<style>@import "bad";</style>',
  '<image href="bad.png"/>',
  '<rect style="fill:u\\72l(x)"/>',
  '<animate attributeName="href"/>',
])("rejects unsafe SVG returned by the library %#", (inside) => {
  expect(() => diagramImage(svg(inside))).toThrow();
});

it("retains local markers, returns only an image and removes measurement nodes on failure", async () => {
  const render = vi.mocked(mermaid.render);
  render.mockRejectedValueOnce(new Error("bad diagram"));
  await expect(drawDiagram("graph TD", false, () => true)).rejects.toThrow(
    "bad diagram",
  );
  expect(document.querySelector(".diagram-measure")).toBeNull();
  const bindFunctions = vi.fn();
  render.mockResolvedValueOnce({
    svg: svg('<path marker-end="url(#arrow)"/>'),
    diagramType: "flowchart",
    bindFunctions,
  });
  const url = await drawDiagram("graph TD\nA-->B", true, () => true);
  expect(url).toMatch(/^data:image\/svg\+xml/);
  expect(decodeURIComponent(url!)).toContain("url(#arrow)");
  expect(mermaid.initialize).toHaveBeenLastCalledWith(
    expect.objectContaining({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "dark",
      htmlLabels: false,
    }),
  );
  expect(bindFunctions).not.toHaveBeenCalled();
  expect(document.querySelector(".diagram-measure,svg")).toBeNull();
});
