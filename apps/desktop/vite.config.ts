import { execSync } from "node:child_process";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { buildPdfReader } from "./scripts/build-pdf-reader.ts";
import { previewGraph } from "./scripts/preview-graph.ts";

const host = process.env.TAURI_DEV_HOST;

function readBuildRevision(): string {
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: path.resolve(import.meta.dirname, "../.."),
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

const buildRevision =
  process.env.TAURI_ENV_PLATFORM || process.env.TAURI_PLATFORM
    ? readBuildRevision()
    : "";

/** Last package name in a pnpm path, so nested copies are not matched by a parent scope. */
function packageNameFromId(id: string): string {
  const marker = "/node_modules/";
  const at = id.lastIndexOf(marker);
  if (at === -1) {
    return "";
  }
  const rest = id.slice(at + marker.length);
  if (rest.startsWith("@")) {
    const parts = rest.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
  }
  return rest.split("/")[0] ?? "";
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "check-preview-modules",
      apply: "build",
      enforce: "pre",
      resolveId(source, importer) {
        if (
          source === "./pdf/reader" &&
          importer?.endsWith("/src/preview/pdf.ts")
        )
          return { id: "/pdf-reader.js", external: "absolute" };
      },
      async writeBundle(options) {
        if (!options.dir) throw new Error("missing output directory");
        await buildPdfReader(options.dir);
      },
      generateBundle(_, bundle) {
        const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
        const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === "preview");
        if (!entry) throw new Error("missing preview entry");
        previewGraph(
          Object.fromEntries(chunks.map((chunk) => [
            chunk.fileName,
            {
              file: chunk.fileName,
              imports: chunk.imports,
              dynamicImports: chunk.dynamicImports,
              modules: chunk.moduleIds,
            },
          ])),
          entry.fileName,
          chunks.find((chunk) => chunk.isEntry && chunk.name === "main")?.fileName,
        );
      },
    },
  ],
  define: {
    __YWORLD_BUILD_REV__: JSON.stringify(buildRevision),
  },
  build: {
    manifest: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        preview: path.resolve(__dirname, "preview.html"),
      },
      output: {
        // manualChunks becomes one Rolldown group with
        // includeDependenciesRecursively enabled, so React (shared with
        // EmbedPDF) and Vue (shared with SuperDoc via Milkdown) were folded
        // into the engine chunks and the entry imported those chunks.
        // Turning recursion off leaves modules that both the engine package
        // and the dynamic entry import inside the dynamic chunk. The engine
        // chunk then imports that chunk while it is still evaluating, and
        // SuperDoc/EmbedPDF construct before Vue, Yjs, Konva, or bidi-js
        // exist. Those shared packages get their own groups.
        strictExecutionOrder: true,
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test(id: string) {
                const name = packageNameFromId(id);
                return name === "react" || name === "react-dom" || name === "scheduler";
              },
              includeDependenciesRecursively: false,
            },
            {
              name: "vendor-vue",
              test(id: string) {
                const name = packageNameFromId(id);
                return name === "vue" || name.startsWith("@vue/");
              },
              includeDependenciesRecursively: false,
            },
            {
              name: "vendor-yjs",
              test(id: string) {
                const name = packageNameFromId(id);
                return name === "yjs" || name === "lib0" || name === "y-protocols";
              },
              includeDependenciesRecursively: false,
            },
            {
              name: "vendor-konva",
              test(id: string) {
                const name = packageNameFromId(id);
                return name === "konva" || name === "fflate";
              },
              includeDependenciesRecursively: false,
            },
            {
              name: "vendor-embedpdf",
              test(id: string) {
                const name = packageNameFromId(id);
                return name.startsWith("@embedpdf/") || name === "bidi-js";
              },
              includeDependenciesRecursively: false,
            },
            {
              name: "vendor-superdoc",
              test(id: string) {
                const name = packageNameFromId(id);
                return (
                  name === "superdoc" ||
                  name === "@superdoc/fonts" ||
                  name === "@fontsource/noto-sans-sc" ||
                  name === "@fontsource/noto-serif-sc"
                );
              },
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? { protocol: "ws", host, port: 1421 }
      : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
