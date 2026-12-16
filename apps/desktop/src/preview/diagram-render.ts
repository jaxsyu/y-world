// Mermaid creates a live measurement tree before returning sanitized SVG.
// Reject resource-bearing syntax and configuration overrides before that step.
export function checkDiagram(source: string) {
  if (source.length > 50_000 || source.split("\n").length > 1000)
    throw new Error("图表过大，请查看源码。");
  if (
    /^\s*---/.test(source) ||
    /%%\s*\{|@\s*\{|\$\$|<\/?[a-z][^<>]*>|(?:&|#)(?:#?\d+|#?x[\da-f]+|[a-z]+);/i.test(
      source.replace(/<br\s*\/?>/gi, ""),
    ) ||
    /(?:^|[;\n])\s*(?:click|link|links|callback|href)\s/i.test(source) ||
    /(?:url|image-set|image|src)\s*\(|@import|@font-face|\/\*|\\|!\[|(?:https?|file|data|javascript|ywasset):/i.test(
      source,
    )
  )
    throw new Error("此图含预览暂不支持的语法或外部资源，仅显示源码。");
}

const elements = new Set([
  "svg",
  "g",
  "defs",
  "style",
  "title",
  "desc",
  "text",
  "tspan",
  "path",
  "line",
  "rect",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "marker",
  "clipPath",
  "mask",
  "linearGradient",
  "radialGradient",
  "stop",
  "use",
  "symbol",
  "pattern",
  "textPath",
]);

function safePaint(value: string) {
  // Local marker and gradient references are needed for arrows and fills.
  return !/url\s*\(|@import|@font-face|image-set\s*\(|\\|\/\*/i.test(
    value.replace(/url\(\s*['"]?#[\w.:-]+['"]?\s*\)/gi, ""),
  );
}

// Never insert returned markup into the reader document or bind callbacks.
// Serialize only the checked root for an inert image with its own ID space.
export function diagramImage(svg: string) {
  const reject = () => new Error("图表包含不支持的 SVG 内容。");
  if (/<!DOCTYPE|<\?/i.test(svg)) throw reject();
  const root = new DOMParser().parseFromString(
    svg,
    "image/svg+xml",
  ).documentElement;
  if (root.localName !== "svg") throw reject();
  for (const node of [root, ...root.querySelectorAll("*")]) {
    if (
      node.namespaceURI !== "http://www.w3.org/2000/svg" ||
      !elements.has(node.localName) ||
      (node.localName === "style" && !safePaint(node.textContent ?? ""))
    )
      throw reject();
    for (const attr of node.attributes) {
      const name = attr.localName.toLowerCase();
      if (
        /^(on|src|base)/.test(name) ||
        (name === "href" && !/^#[\w.:-]+$/.test(attr.value)) ||
        !safePaint(attr.value)
      )
        throw reject();
    }
  }
  const view = root
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    view?.length !== 4 ||
    !view.every(Number.isFinite) ||
    view[2] <= 0 ||
    view[3] <= 0
  )
    throw new Error("无法确定图表尺寸。");
  root.removeAttribute("style");
  root.setAttribute("width", String(view[2]));
  root.setAttribute("height", String(view[3]));
  return (
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(new XMLSerializer().serializeToString(root))
  );
}

// initialize() affects all diagrams in this WebView. Serialize across page
// changes as well as within a page, including an already-running old render.
let tail = Promise.resolve();
let sequence = 0;
export function drawDiagram(
  source: string,
  dark: boolean,
  current: () => boolean,
) {
  const task = tail.then(async () => {
    if (!current()) return;
    checkDiagram(source);
    const { default: mermaid } = await import("mermaid");
    if (!current()) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: dark ? "dark" : "default",
      fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      suppressErrorRendering: true,
      logLevel: "fatal",
      maxEdges: 500,
      maxTextSize: 50_000,
    });
    const host = document.createElement("div");
    host.className = "diagram-measure";
    host.setAttribute("aria-hidden", "true");
    document.body.append(host);
    try {
      const id = "yw-diagram-" + ++sequence;
      const { svg } = await mermaid.render(id, source, host);
      if (current()) return diagramImage(svg);
    } finally {
      host.remove();
    }
  });
  tail = task.then(
    () => {},
    () => {},
  );
  return task;
}
