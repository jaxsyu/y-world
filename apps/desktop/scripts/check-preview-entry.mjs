import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { pdfGraph, previewGraph } from "./preview-graph.ts";

const dist = path.resolve(import.meta.dirname, "../dist");
const manifestPath = path.join(dist, ".vite/manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const { files, dynamic, css, assets } = previewGraph(manifest);
function sizes(file) {
  const buffer = readFileSync(path.join(dist, file));
  return { raw: buffer.length, gzip: gzipSync(buffer).length };
}
let gzip = 0;
let bytes = 0;
const hits = [];
for (const file of files) {
  const size = sizes(file);
  bytes += size.raw;
  gzip += size.gzip;
}
for (const file of dynamic) {
  const size = sizes(file);
  console.log(`preview_dynamic=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
for (const file of css) {
  const size = sizes(file);
  console.log(`preview_css=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
for (const file of assets) {
  const size = sizes(file);
  console.log(`preview_asset=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
console.log(`preview_entry_gzip=${gzip}`);

console.log(`preview_entry_files=${files.size}`);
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

// Vite omits external imports from manifest.json. Verify the literal edge
// in the emitted code and follow its own manifest all the way to the assets.
const bridge = manifest["src/preview/pdf.ts"]?.file;
if (!dynamic.has(bridge)) throw new Error("missing lazy PDF bridge");
for (const file of [...files, ...dynamic]) {
  const code = readFileSync(path.join(dist, file), "utf8");
  if (
    file === bridge
      ? !/import\([`'"]\/pdf-reader\.js[`'"]\)/.test(code)
      : code.includes("/pdf-reader.js")
  )
    throw new Error("invalid PDF reader import in " + file);
}
const reader = pdfGraph(
  JSON.parse(readFileSync(path.join(dist, ".vite/pdf-manifest.json"), "utf8")),
);
const html = readFileSync(path.join(dist, "preview.html"), "utf8");
for (const file of [bridge, ...reader.files, ...reader.assets]) {
  if (html.includes(file)) throw new Error("preloaded PDF resource " + file);
}
for (const file of [...reader.files, ...reader.assets]) {
  const size = sizes(file);
  console.log(`pdf_reader=${file} bytes=${size.raw} gzip=${size.gzip}`);
}
console.log("pdf_reader_isolated=yes");
