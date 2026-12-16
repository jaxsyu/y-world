import { build } from "vite";
import { checkReaderModule } from "./preview-graph.ts";

// A second compilation prevents the editor's vendor-embedpdf group (including
// React) from absorbing the reader. Identical hashed Worker/WASM assets can
// share disk bytes. Each WebView still creates its own engine and Worker.
export async function buildPdfReader(outDir: string) {
  await build({
    configFile: false,
    publicDir: false,
    plugins: [
      {
        name: "check-pdf-reader",
        generateBundle(_, bundle) {
          for (const chunk of Object.values(bundle)) {
            if (chunk.type !== "chunk") continue;
            chunk.moduleIds.forEach(checkReaderModule);
            for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
              if (!bundle[id]) throw new Error("external PDF dependency " + id);
            }
          }
        },
      },
    ],
    build: {
      outDir,
      emptyOutDir: false,
      manifest: ".vite/pdf-manifest.json",
      rollupOptions: {
        input: "src/preview/pdf/reader.ts",
        preserveEntrySignatures: "strict",
        output: {
          strictExecutionOrder: true,
          entryFileNames: "pdf-reader.js",
          chunkFileNames: "assets/pdf-reader-[name]-[hash].js",
        },
      },
    },
  });
}
