import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(rootDir, "../../fixtures");

export default defineConfig({
  root: path.join(rootDir, "e2e/harness"),
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
    },
  },
  plugins: [
    {
      name: "serve-fixtures",
      configureServer(server) {
        server.middlewares.use("/fixtures", (req, res, next) => {
          const raw = req.url?.split("?")[0] ?? "";
          const name = decodeURIComponent(raw.replace(/^\//, ""));
          if (!name || name.includes("..")) {
            res.statusCode = 400;
            res.end();
            return;
          }
          const file = path.join(fixturesDir, name);
          if (!file.startsWith(fixturesDir) || !fs.existsSync(file)) {
            next();
            return;
          }
          res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          );
          fs.createReadStream(file).pipe(res);
        });
      },
    },
  ],
  server: {
    port: 5199,
    strictPort: true,
  },
});