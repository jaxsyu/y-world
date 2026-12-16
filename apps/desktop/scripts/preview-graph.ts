interface Chunk {
  file: string;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
  assets?: string[];
  modules?: string[];
}

// Inspect the actual package in a pnpm path, not a parent or peer suffix.
// This also catches UI libraries folded into an innocuously named chunk.
function forbiddenModule(id: string) {
  const normalized = id.replaceAll("\\", "/");
  const pkg = normalized.split("/node_modules/").at(-1)!;
  if (pkg !== normalized)
    return /^(?:react|react-dom|react-router(?:-dom)?|vue|@vue|zustand|@milkdown|codemirror|@codemirror|superdoc|@superdoc|@embedpdf|pdfium|@pdfium)(?:\/|$)/i.test(
      pkg,
    );
  return /\/src\/(?:main\.tsx|app\/|components\/|features\/(?:pdf|docx)\/|features\/markdown\/markdown-engine\.tsx)/.test(
    normalized,
  );
}

const forbiddenFile =
  /(?:^|\/)(?:vendor-|desktop-|(?:react(?:-dom)?|vue|zustand|milkdown|codemirror|superdoc|embedpdf|pdfium|pdf-reader|pdf-engine|docx-engine)[.-])/i;

export function previewGraph(
  graph: Record<string, Chunk>,
  entry = "preview.html",
  main = graph["index.html"]?.file,
) {
  const files = new Set<string>();
  const dynamic = new Set<string>();
  const css = new Set<string>();
  const assets = new Set<string>();
  const lazy = new Set<string>();
  const seen = new Set<string>();
  function walk(key: string, output: Set<string>) {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = graph[key];
    if (!chunk?.file) throw new Error("missing preview dependency " + key);
    if (
      chunk.file === main ||
      forbiddenFile.test(chunk.file) ||
      chunk.assets?.some((file) => forbiddenFile.test(file)) ||
      chunk.css?.some((file) => forbiddenFile.test(file)) ||
      chunk.modules?.some(forbiddenModule)
    )
      throw new Error("forbidden preview dependency " + chunk.file);
    if (!files.has(chunk.file)) output.add(chunk.file);
    chunk.css?.forEach((file) => css.add(file));
    chunk.assets?.forEach((file) => assets.add(file));
    chunk.dynamicImports?.forEach((id) => {
      // The separately compiled graph is validated by pdfGraph. The only
      // cross-build edge must itself originate from the lazy PDF bridge.
      if (
        id === "/pdf-reader.js" &&
        output === dynamic &&
        chunk.modules?.some((m) => m.endsWith("/src/preview/pdf.ts"))
      )
        return;
      lazy.add(id);
    });
    chunk.imports?.forEach((id) => walk(id, output));
  }
  walk(entry, files);
  // Iteration includes further dynamic edges discovered in lazy subgraphs.
  for (const key of lazy) walk(key, dynamic);
  return { files, dynamic, css, assets };
}

// Only the engine's runtime dependencies belong to the separate build.
// This whitelist applies to modules in every chunk, including lazy imports.
export function checkReaderModule(id: string) {
  const normalized = id.replaceAll("\\", "/");
  const pkg = normalized.split("/node_modules/").at(-1)!;
  if (pkg !== normalized) {
    if (
      /^@embedpdf\/(engine|engine-core|engine-runtime-wasm32|core-fonts|default-fallback-fonts)\//.test(
        pkg,
      )
    )
      return;
  } else if (
    normalized.endsWith("/src/preview/pdf/reader.ts") ||
    /^\0(?:vite|rolldown)\//.test(normalized)
  )
    return;
  throw new Error("forbidden PDF reader module " + id);
}

export function pdfGraph(graph: Record<string, Chunk>) {
  const files = new Set<string>();
  const assets = new Set<string>();
  const seen = new Set<string>();
  function visit(key: string) {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = graph[key];
    if (
      !chunk ||
      chunk.css?.length ||
      !/^(pdf-reader\.js|assets\/pdf-reader-[\w.-]+\.js)$/.test(chunk.file)
    )
      throw new Error("invalid PDF reader dependency " + key);
    files.add(chunk.file);
    for (const asset of chunk.assets ?? []) {
      if (
        !/^assets\/(?:(?:embedpdf|encoder)-worker-[\w-]+\.js|embedpdf-[\w-]+\.wasm)$/.test(
          asset,
        )
      )
        throw new Error("invalid PDF reader asset " + asset);
      assets.add(asset);
    }
    for (const child of [
      ...(chunk.imports ?? []),
      ...(chunk.dynamicImports ?? []),
    ])
      visit(child);
  }
  visit("src/preview/pdf/reader.ts");
  if (
    !files.has("pdf-reader.js") ||
    ![...assets].some((file) => file.endsWith(".wasm")) ||
    ![...assets].some((file) => file.startsWith("assets/embedpdf-worker-"))
  )
    throw new Error("incomplete PDF reader build");
  return { files, assets };
}
