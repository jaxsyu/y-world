/**
 * Report the Vite production chunk graph for index.html.
 *
 * Usage:
 *   node scripts/chunk-graph.mjs [distDir] [--check]
 *
 * --check exits 1 when EmbedPDF or SuperDoc chunks are in the initial
 * HTML or in the main script's static import graph. No extra dependencies.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2).filter((arg) => arg !== "--check");
const check = process.argv.includes("--check");
const dist = path.resolve(
  args[0] ?? path.resolve(import.meta.dirname, "../dist"),
);

const ENGINE_NAME =
  /(?:^|[^a-z0-9])(vendor-embedpdf|vendor-superdoc|docx-engine|pdf-engine|embedpdf|superdoc)(?:[^a-z0-9]|$)/i;

function relPosix(file) {
  return file.split(path.sep).join("/");
}

function normalizeRef(href) {
  const clean = href.split("?")[0].split("#")[0];
  return clean.replace(/^\//, "").replace(/^\.\//, "");
}

function resolveSpec(fromRel, spec) {
  const base = path.posix.dirname(fromRel);
  return path.posix.normalize(path.posix.join(base, spec));
}

function readText(rel) {
  return readFileSync(path.join(dist, rel), "utf8");
}

function fileBytes(rel) {
  const buf = readFileSync(path.join(dist, rel));
  return { bytes: buf.length, gzip: gzipSync(buf).length };
}

function parseHtml(html) {
  const scripts = [];
  const preloads = [];
  const styles = [];
  for (const tag of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = /src="([^"]+)"/i.exec(tag[0])?.[1];
    if (src) {
      scripts.push(normalizeRef(src));
    }
  }
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const href = /href="([^"]+)"/i.exec(tag[0])?.[1];
    if (!href) {
      continue;
    }
    const rel = normalizeRef(href);
    if (/\brel="modulepreload"/i.test(tag[0])) {
      preloads.push(rel);
    }
    if (/\brel="stylesheet"/i.test(tag[0])) {
      styles.push(rel);
    }
  }
  return { scripts, preloads, styles };
}

function specs(code, kind) {
  const found = [];
  if (kind === "dynamic") {
    for (const match of code.matchAll(/\bimport\s*\(\s*[`"'](\.[^`"']+)[`"']/g)) {
      found.push(match[1]);
    }
    return found;
  }
  for (const match of code.matchAll(
    /\bfrom["'](\.[^"']+)["']|\bimport["'](\.[^"']+)["']/g,
  )) {
    found.push(match[1] ?? match[2]);
  }
  return found;
}

function walkStatic(entry) {
  const seen = new Set();
  const edges = [];
  const dynamic = [];
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift();
    if (!file || seen.has(file)) {
      continue;
    }
    seen.add(file);
    if (!existsSync(path.join(dist, file))) {
      continue;
    }
    const code = readText(file);
    for (const spec of specs(code, "static")) {
      const child = resolveSpec(file, spec);
      edges.push([file, child]);
      if (!seen.has(child)) {
        queue.push(child);
      }
    }
    for (const spec of specs(code, "dynamic")) {
      dynamic.push([file, resolveSpec(file, spec)]);
    }
  }
  return { files: [...seen], edges, dynamic };
}

function pathsTo(edges, entry, target) {
  const byParent = new Map();
  for (const [parent, child] of edges) {
    const list = byParent.get(parent) ?? [];
    list.push(child);
    byParent.set(parent, list);
  }
  const paths = [];
  const walk = (node, trail) => {
    if (trail.length > 12 || trail.includes(node)) {
      return;
    }
    const next = [...trail, node];
    if (node === target) {
      paths.push(next);
      return;
    }
    for (const child of byParent.get(node) ?? []) {
      walk(child, next);
    }
  };
  walk(entry, []);
  return paths;
}

function isEngine(rel) {
  return ENGINE_NAME.test(path.posix.basename(rel));
}

function manifestNote() {
  const manifestPath = path.join(dist, ".vite/manifest.json");
  if (!existsSync(manifestPath)) {
    return "manifest=absent";
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entry = manifest["index.html"];
  if (!entry) {
    return "manifest=no-index-html";
  }
  const lines = [
    `manifest_entry=${entry.file}`,
    `manifest_imports=${(entry.imports ?? []).join(",") || "-"}`,
    `manifest_dynamic=${(entry.dynamicImports ?? []).join(",") || "-"}`,
    `manifest_css=${(entry.css ?? []).join(",") || "-"}`,
  ];
  return lines.join("\n");
}

function listAssets() {
  const dir = path.join(dist, "assets");
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir).map((name) => `assets/${name}`);
}

if (!existsSync(path.join(dist, "index.html"))) {
  console.error(`index.html missing in ${dist}`);
  process.exit(1);
}

const html = parseHtml(readText("index.html"));
const entry = html.scripts[0];
if (!entry) {
  console.error("index.html has no module script");
  process.exit(1);
}

const graph = walkStatic(entry);
const htmlFiles = [...new Set([...html.scripts, ...html.preloads, ...html.styles])];
const staticFiles = graph.files.filter((file) => existsSync(path.join(dist, file)));
const htmlSet = new Set(htmlFiles);
const staticSet = new Set(staticFiles);

const engineInHtml = htmlFiles.filter(isEngine);
const engineInStatic = staticFiles.filter(isEngine);
const htmlOnly = htmlFiles.filter((file) => !staticSet.has(file));
const staticOnly = staticFiles.filter((file) => !htmlSet.has(file));

const sized = new Map();
function sizeOf(rel) {
  if (!sized.has(rel)) {
    sized.set(rel, existsSync(path.join(dist, rel)) ? fileBytes(rel) : null);
  }
  return sized.get(rel);
}

function sum(files) {
  let bytes = 0;
  let gzip = 0;
  for (const file of files) {
    const size = sizeOf(file);
    if (!size) {
      continue;
    }
    bytes += size.bytes;
    gzip += size.gzip;
  }
  return { bytes, gzip, files: files.length };
}

console.log(`dist=${dist}`);
console.log(manifestNote());
console.log(`html_scripts=${html.scripts.join(",") || "-"}`);
console.log(`html_modulepreload=${html.preloads.join(",") || "-"}`);
console.log(`html_styles=${html.styles.join(",") || "-"}`);
console.log("");
console.log("static_edges");
for (const [parent, child] of graph.edges) {
  console.log(`  ${parent} -> ${child}`);
}
console.log("");
console.log("dynamic_from_static_graph");
if (graph.dynamic.length === 0) {
  console.log("  -");
} else {
  for (const [parent, child] of graph.dynamic) {
    console.log(`  ${parent} -> ${child}`);
  }
}
console.log("");
console.log("engine_paths");
const engineTargets = [...new Set([...engineInHtml, ...engineInStatic])];
if (engineTargets.length === 0) {
  console.log("  -");
} else {
  for (const target of engineTargets) {
    const found = pathsTo(graph.edges, entry, target);
    if (found.length === 0) {
      console.log(`  ${target} html_only`);
      continue;
    }
    for (const trail of found) {
      console.log(`  ${trail.join(" -> ")}`);
    }
  }
}
console.log("");
console.log("file\tbytes\tgzip\tin_html\tin_static\tengine");
const rows = [...new Set([...htmlFiles, ...staticFiles, ...listAssets()])].sort();
for (const file of rows) {
  const size = sizeOf(file);
  if (!size) {
    console.log(`${file}\tMISSING\t\t${htmlSet.has(file) ? "yes" : "no"}\t${staticSet.has(file) ? "yes" : "no"}\t${isEngine(file) ? "yes" : "no"}`);
    continue;
  }
  console.log(
    `${file}\t${size.bytes}\t${size.gzip}\t${htmlSet.has(file) ? "yes" : "no"}\t${staticSet.has(file) ? "yes" : "no"}\t${isEngine(file) ? "yes" : "no"}`,
  );
}
console.log("");
const htmlSum = sum(htmlFiles);
const staticSum = sum(staticFiles);
console.log(
  `initial_html_bytes=${htmlSum.bytes} initial_html_gzip=${htmlSum.gzip} files=${htmlSum.files}`,
);
console.log(
  `static_graph_bytes=${staticSum.bytes} static_graph_gzip=${staticSum.gzip} files=${staticSum.files}`,
);
console.log(`html_not_in_static=${htmlOnly.join(",") || "-"}`);
console.log(`static_not_in_html=${staticOnly.join(",") || "-"}`);

if (check && (engineInHtml.length > 0 || engineInStatic.length > 0)) {
  console.error(
    `check:chunks failed: ${[...new Set([...engineInHtml, ...engineInStatic])].join(", ")}`,
  );
  process.exit(1);
}
if (check) {
  console.log("check:chunks=ok");
}
