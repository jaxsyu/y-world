import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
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
const lazyKeys = new Set();
const seen = new Set();
function walk(key) {
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk?.file) {
    throw new Error("missing manifest chunk " + key);
  }
  files.push(chunk.file);
  for (const id of chunk.dynamicImports ?? []) lazyKeys.add(id);
  for (const name of chunk.imports ?? []) {
    walk(name);
  }
}
walk("preview.html");

const staticCount = files.length;
for (const key of lazyKeys) walk(key);
const dynamic = files.splice(staticCount);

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
const forbiddenFile =
  /vendor-|desktop-|react|vue|milkdown|codemirror|superdoc|embedpdf|pdfium/i;
const mainFile = manifest["index.html"]?.file;
function sizes(file) {
  const buffer = readFileSync(path.join(dist, file));
  return { raw: buffer.length, gzip: gzipSync(buffer).length };
}
let gzip = 0;
let bytes = 0;
const hits = [];
for (const file of files) {
  const full = path.join(dist, file);
  const source = readFileSync(full, "utf8");
  const size = sizes(file);
  bytes += size.raw;
  gzip += size.gzip;
  if (forbiddenFile.test(path.basename(file)) || file === mainFile) {
    hits.push(`${file}: forbidden chunk`);
  }
  for (const word of forbidden) {
    if (source.includes(word)) {
      hits.push(`${file}: ${word}`);
    }
  }
}
for (const file of dynamic) {
  const size = sizes(file);
  console.log(`preview_dynamic=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
for (const file of entry.css ?? []) {
  const size = sizes(file);
  console.log(`preview_css=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
console.log(`preview_entry_gzip=${gzip}`);

console.log(`preview_entry_files=${files.length}`);
console.log(`preview_entry_bytes=${bytes}`);
for (const file of files) {
  console.log(
    `preview_file=${file} bytes=${statSync(path.join(dist, file)).size}`,
  );
}
// Phase 1B, production Vite static JS. Roughly 5% for small fixes and
// variation in shared chunks. New renderers must stay outside the entry.
const limits = { raw: 220_000, gzip: 70_000 };
if (bytes > limits.raw || gzip > limits.gzip) {
  hits.push(
    `preview entry exceeds budget (raw ${limits.raw}, gzip ${limits.gzip})`,
  );
}
if (hits.length) {
  console.error(hits.join("\n"));
  process.exit(1);
}
console.log("preview_entry_isolated=yes");
