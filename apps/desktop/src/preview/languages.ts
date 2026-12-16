// Keep this table in the reader so plain text never imports the highlighter.
const aliases = {
  js: "javascript",
  javascript: "javascript",
  jsx: "javascript",
  ts: "typescript",
  typescript: "typescript",
  tsx: "typescript",
  py: "python",
  python: "python",
  rs: "rust",
  rust: "rust",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  "c++": "cpp",
  cxx: "cpp",
  hpp: "cpp",
  json: "json",
  html: "xml",
  xml: "xml",
  css: "css",
  sql: "sql",
  bash: "bash",
  shell: "bash",
  sh: "bash",
  yaml: "yaml",
  yml: "yaml",
} as const;

export type Language = (typeof aliases)[keyof typeof aliases];

export function codeLanguage(name: string, source: string) {
  if (!Object.hasOwn(aliases, name) || !source || source.length > 50_000)
    return;
  return aliases[name as keyof typeof aliases];
}
