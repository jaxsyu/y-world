import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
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