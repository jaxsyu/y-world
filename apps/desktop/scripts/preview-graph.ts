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
  /(?:^|\/)(?:vendor-|desktop-|(?:react(?:-dom)?|vue|zustand|milkdown|codemirror|superdoc|embedpdf|pdfium|pdf-engine|docx-engine)[.-])/i;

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
    chunk.dynamicImports?.forEach((id) => lazy.add(id));
    chunk.imports?.forEach((id) => walk(id, output));
  }
  walk(entry, files);
  // Iteration includes further dynamic edges discovered in lazy subgraphs.
  for (const key of lazy) walk(key, dynamic);
  return { files, dynamic, css, assets };
}
