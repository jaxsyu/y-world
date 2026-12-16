import { expect, it } from "vitest";
import { checkReaderModule, pdfGraph, previewGraph } from "./preview-graph";

function graph() {
  return {
    "preview.html": {
      file: "preview.js",
      imports: ["shared"],
      dynamicImports: ["lazy"],
    },
    "index.html": { file: "main.js" },
    shared: { file: "shared.js", css: ["base.css"] },
    lazy: {
      file: "lazy.js",
      imports: ["alias", "bridge"],
      css: ["base.css", "lazy.css"],
    },
    alias: { file: "shared.js", dynamicImports: ["deep"] },
    bridge: {
      file: "bridge.js",
      imports: ["shared"],
      dynamicImports: ["lazy"],
    },
    deep: {
      file: "preview-reactivity.js",
      imports: ["bridge"],
      assets: ["font.woff2"],
      modules: ["/node_modules/.pnpm/item_react@19/node_modules/item/ok.js"],
    },
  };
}

it("counts files once and walks nested imports, aliases, resources and cycles", () => {
  const { files, dynamic, css, assets } = previewGraph(graph());
  expect([...files]).toEqual(["preview.js", "shared.js"]);
  expect([...dynamic]).toEqual([
    "lazy.js",
    "bridge.js",
    "preview-reactivity.js",
  ]);
  expect([...css]).toEqual(["base.css", "lazy.css"]);
  expect([...assets]).toEqual(["font.woff2"]);
});

it.each(["index.html", "missing"])(
  "rejects indirect dynamic edges to %s",
  (key) => {
    const input = graph();
    input.deep.imports.push(key);
    expect(() => previewGraph(input)).toThrow(/preview dependency/);
  },
);

it.each(["vendor-x.js", "desktop-main.js", "zustand.js", "pdfium.wasm"])(
  "rejects lazy %s",
  (file) => {
    const input = graph();
    input.deep.file = file;
    expect(() => previewGraph(input)).toThrow(/forbidden/);
  },
);

it.each([
  "react",
  "vue",
  "@vue/shared",
  "zustand",
  "@milkdown/kit",
  "@codemirror/view",
  "@superdoc/docx-engine",
  "@embedpdf/core",
  "pdfium",
])("rejects %s bundled under an unrelated name", (pkg) => {
  const input = graph();
  input.deep.modules.push(
    "C:\\node_modules\\.pnpm\\nested\\node_modules\\" + pkg + "/index.js",
  );
  expect(() => previewGraph(input)).toThrow(/forbidden/);
});

it("rejects a PDF engine resource reached only from a nested lazy chunk", () => {
  const input = graph();
  input.deep.assets.push("assets/pdfium-deadbeef.wasm");
  expect(() => previewGraph(input)).toThrow(/forbidden/);
});

it("allows only a lazy bridge to the independent PDF build", () => {
  const input = graph();
  Object.assign(input.deep, { dynamicImports: ["/pdf-reader.js"] });
  expect(() => previewGraph(input)).toThrow();
  input.deep.modules = ["/src/preview/pdf.ts"];
  expect(() => previewGraph(input)).not.toThrow();
  input["preview.html"].imports.push("deep");
  expect(() => previewGraph(input)).toThrow();
});

it.each([
  "react",
  "@embedpdf/plugin-actions",
  "@embedpdf/plugin-page-edit",
  "@embedpdf/plugin-annotation",
  "@embedpdf/react",
  "@tauri-apps/api",
])("rejects %s in the reader compilation", (pkg) => {
  expect(() =>
    checkReaderModule(
      "/node_modules/@embedpdf/engine/node_modules/" + pkg + "/index.js",
    ),
  ).toThrow();
});

it("checks nested PDF modules, missing assets, styles and editor chunks", () => {
  const input = {
    "src/preview/pdf/reader.ts": {
      file: "pdf-reader.js",
      dynamicImports: ["lazy"],
      assets: ["assets/embedpdf-worker-a.js"],
    },
    lazy: {
      file: "assets/pdf-reader-runtime-x.js",
      assets: ["assets/embedpdf-x.wasm"],
      css: [] as string[],
    },
  };
  expect(pdfGraph(input).assets.size).toBe(2);
  input.lazy.css.push("editor.css");
  expect(() => pdfGraph(input)).toThrow();
  input.lazy.css.pop();
  input.lazy.assets.push("assets/vendor-react.js");
  expect(() => pdfGraph(input)).toThrow();
  input.lazy.assets = [];
  expect(() => pdfGraph(input)).toThrow();
  input.lazy.file = "assets/vendor-embedpdf-x.js";
  expect(() => pdfGraph(input)).toThrow(/dependency/);
});
