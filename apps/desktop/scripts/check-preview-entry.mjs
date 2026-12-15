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

// Static graph only. The app entry chunk is named desktop-*.js (the HTML
// file is still index.html). This walk starts at preview.html and must not
// pick up that chunk or any vendor-* group.
const files = [];
const seen = new Set();
function walk(key) {
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk?.file) {
    return;
  }
  files.push(chunk.file);
  for (const name of chunk.imports ?? []) {
    walk(name);
  }
}
walk("preview.html");

const dynamic = [];
for (const name of entry.dynamicImports ?? []) {
  const chunk = manifest[name];
  if (chunk?.file) {
    dynamic.push(chunk.file);
  }
}

const forbidden = [
  "react-dom",
  "react.production",
  "vue",
  "zustand",
  "milkdown",
  "codemirror",
  "CodeMirror",
  "superdoc",
  "@embedpdf",
  "pdfium",
];
const forbiddenFile = /vendor-|desktop-|react|vue|milkdown|codemirror|superdoc|embedpdf|pdfium/i;
const mainFile = manifest["index.html"]?.file;
let bytes = 0;
const hits = [];
for (const file of files) {
  const full = path.join(dist, file);
  const source = readFileSync(full, "utf8");
  bytes += statSync(full).size;
  if (forbiddenFile.test(path.basename(file)) || file === mainFile) {
    hits.push(`${file}: forbidden chunk`);
  }
  for (const word of forbidden) {
    if (source.includes(word)) {
      hits.push(`${file}: ${word}`);
    }
  }
}
if (dynamic.length) {
  console.log(`preview_dynamic=${dynamic.join(",")}`);
}

console.log(`preview_entry_files=${files.length}`);
console.log(`preview_entry_bytes=${bytes}`);
for (const file of files) {
  console.log(`preview_file=${file} bytes=${statSync(path.join(dist, file)).size}`);
}
if (hits.length) {
  console.error(hits.join("\n"));
  process.exit(1);
}
console.log("preview_entry_isolated=yes");
