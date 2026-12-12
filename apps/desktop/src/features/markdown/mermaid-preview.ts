let mermaidReady: Promise<typeof import("mermaid").default> | null = null;

function loadMermaid() {
  mermaidReady ??= import("mermaid").then((mod) => {
    mod.default.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      fontFamily: "inherit",
    });
    return mod.default;
  });
  return mermaidReady;
}

export function renderMermaidPreview(
  language: string,
  content: string,
  failureMessage: string,
): HTMLElement | null {
  if (language !== "mermaid") {
    return null;
  }
  const host = document.createElement("div");
  host.className = "yw-mermaid";
  const id = `yw-mermaid-${crypto.randomUUID().replaceAll("-", "")}`;
  void loadMermaid()
    .then((mermaid) => mermaid.render(id, content))
    .then(({ svg }) => {
      host.innerHTML = svg;
    })
    .catch(() => {
      host.textContent = failureMessage;
    });
  return host;
}
