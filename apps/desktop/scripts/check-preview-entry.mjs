import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const dist = path.resolve(import.meta.dirname, "../dist");
const manifestPath = path.join(dist, ".vite/manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const entry = manifest["preview.html"];
if (!entry?.file) {
  console.error("preview.html missing from vite manifest");
  process.exit(1);
}

const files = new Set([entry.file]);
const queue = [...(entry.imports ?? []), ...(entry.dynamicImports ?? [])];
for (const name of queue) {
  const chunk = manifest[name];
  if (chunk?.file) {
    files.add(chunk.file);
  }
}

const forbidden = [
  "react-dom",
  "react.production",
  "zustand",
  "milkdown",
  "codemirror",
  "CodeMirror",
  "superdoc",
  "@embedpdf",
  "pdfium",
];
let bytes = 0;
const hits = [];
for (const file of files) {
  const full = path.join(dist, file);
  const source = readFileSync(full, "utf8");
  bytes += statSync(full).size;
  for (const word of forbidden) {
    if (source.includes(word)) {
      hits.push(`${file}: ${word}`);
    }
  }
}

console.log(`preview_entry_files=${files.size}`);
console.log(`preview_entry_bytes=${bytes}`);
for (const file of files) {
  console.log(`preview_file=${file} bytes=${statSync(path.join(dist, file)).size}`);
}
if (hits.length) {
  console.error(hits.join("\n"));
  process.exit(1);
}
console.log("preview_entry_isolated=yes");
