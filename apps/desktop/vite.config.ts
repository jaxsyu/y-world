import { execSync } from "node:child_process";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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

export default defineConfig({
  plugins: [react()],
  define: {
    __YWORLD_BUILD_REV__: JSON.stringify(buildRevision),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/superdoc") ||
            id.includes("node_modules/@superdoc/fonts") ||
            id.includes("node_modules/@fontsource/noto-serif-sc") ||
            id.includes("node_modules/@fontsource/noto-sans-sc")
          ) {
            return "vendor-superdoc";
          }
          if (id.includes("node_modules/@embedpdf")) {
            return "vendor-embedpdf";
          }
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