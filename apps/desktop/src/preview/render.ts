import rehypeSanitize, { defaultSchema, type Options } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkRehype from "remark-rehype";
import { joinSplitHtml } from "@/core/html-merge";
import { remarkLooseImage } from "@/core/loose-image";
import { splitFrontMatter } from "@/core/markdown-front-matter";
import {
  markdownParser,
  scanMarkdownHeadings,
  type MarkdownNode,
  type MarkdownTree,
} from "@/core/markdown-outline";
import {
  buildSafeHtml,
  readInlineHtmlTag,
} from "@/features/markdown/html-policy";

type HtmlTree = ReturnType<ReturnType<typeof rehypeSanitize>>;
type HtmlNode = HtmlTree["children"][number];
type HtmlElement = Extract<HtmlNode, { type: "element" }>;

const schema: Options = {
  ...defaultSchema,
  // Only generated IDs reach the schema. Prefixing them again breaks GFM backrefs.
  clobberPrefix: "",
  protocols: { ...defaultSchema.protocols, href: ["http", "https", "mailto"] },
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "mark",
    "video",
    "audio",
    "iframe",
    "col",
    "colgroup",
    "caption",
  ],
  attributes: {
    ...defaultSchema.attributes,
    "*": [
      ...(defaultSchema.attributes?.["*"] ?? []),
      "style",
      "dataSource",
      "dataHtmlHeading",
      "dataHtmlSource",
    ],
    iframe: ["src", "sandbox", "referrerPolicy"],
    video: ["controls", "loop", "muted", "preload"],
    audio: ["controls", "loop", "muted", "preload"],
  },
  required: {
    ...defaultSchema.required,
    iframe: { sandbox: "", referrerPolicy: "no-referrer" },
  },
};

export function linkKind(href: string) {
  if (!href || href !== href.trim() || /[\\\p{Cc}]/u.test(href)) return null;
  if (href.startsWith("#")) return "anchor";
  if (/^(https?:\/\/|mailto:)/i.test(href)) {
    try {
      const url = new URL(href);
      return url.username || url.password ? null : "external";
    } catch {
      return null;
    }
  }
  try {
    const path = decodeURIComponent(href.split(/[?#]/, 1)[0]);
    return !path || path.startsWith("/") || /[:\\\p{Cc}]/u.test(path)
      ? null
      : "local";
  } catch {
    return null;
  }
}

// Only transfer attributes from the shared whitelist builder. No raw HTML passthrough.
function toHast(node: Node): HtmlElement["children"][number] {
  if (!(node instanceof Element))
    return { type: "text", value: node.textContent ?? "" };
  const properties: HtmlElement["properties"] = {};
  for (const { name, value } of node.attributes) {
    if (name === "datasource") properties.dataSource = value;
    else if (["controls", "loop", "muted", "open"].includes(name))
      properties[name] = true;
    else if (name !== "class") properties[name] = value;
  }
  if (/^h[1-6]$/.test(node.localName)) properties.dataHtmlHeading = true;
  return {
    type: "element",
    tagName: node.localName,
    properties,
    children: Array.from(node.childNodes, toHast),
  };
}

function fragment(value: string, block: boolean): MarkdownNode {
  const safe = buildSafeHtml(value, true);
  if (!safe)
    return {
      type: "text",
      value,
      data: {
        hName: block ? "div" : "span",
        hProperties: { dataHtmlSource: true },
      },
    };
  for (const { element, src } of safe.media)
    element.setAttribute("dataSource", src);
  const children = Array.from(safe.fragment.childNodes, toHast);
  return {
    type: "text",
    value: "",
    data: { hName: block ? "div" : "span", hChildren: children },
  };
}

// Run before remark-rehype, which otherwise silently drops html nodes.
function prepare(parent: MarkdownTree | MarkdownNode, body: string) {
  if (!("children" in parent)) return;
  const nodes: MarkdownNode[] = parent.children;
  const stack: { tag: string; index: number }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const start = node.position?.start.offset;
    if (node.type === "paragraph" && start != null) {
      const raw = body.slice(start, node.position?.end.offset);
      if (/^(?:\$\$[\s\S]+\$\$|\$[^$\n]+\$|\\\[[\s\S]+\\\])\s*$/.test(raw)) {
        nodes[i] = { type: "code", lang: "math", value: raw };
        continue;
      }
    }
    if (node.type !== "html") {
      prepare(node, body);
      continue;
    }
    // Inline scripts can be split into HTML, markdown (even images), and
    // closing HTML. Preserve the entire literal range without activating it.
    if (
      start != null &&
      /^<script(?:\s|>)/i.test(node.value) &&
      !/<\/script\s*>/i.test(node.value)
    ) {
      let end = i + 1;
      while (end < nodes.length) {
        const part = nodes[end];
        if (part.type === "html" && /^<\/script\s*>/i.test(part.value)) break;
        end++;
      }
      const last = nodes[Math.min(end, nodes.length - 1)];
      nodes.splice(
        i,
        end - i + 1,
        fragment(body.slice(start, last.position?.end.offset), false),
      );
      continue;
    }
    const tag = readInlineHtmlTag(node.value);
    if (tag?.role === "open") stack.push({ tag: tag.tag, index: i });
    if (tag?.role === "close" && stack.at(-1)?.tag === tag.tag) {
      const open = stack.pop()!;
      const first = nodes[open.index];
      if (first.type === "text") {
        const safe = buildSafeHtml(first.value + node.value, true);
        const el = safe?.fragment.firstElementChild;
        if (el?.localName === tag.tag) {
          const style = el.getAttribute("style");
          const children = nodes.slice(open.index + 1, i) as Extract<
            MarkdownNode,
            { type: "emphasis" }
          >["children"];
          nodes.splice(open.index, i - open.index + 1, {
            type: "emphasis",
            children,
            data: { hName: tag.tag, hProperties: style ? { style } : {} },
          });
          i = open.index;
          continue;
        }
      }
    }
    nodes[i] = fragment(
      node.value,
      parent.type === "root" ||
        parent.type === "blockquote" ||
        parent.type === "listItem",
    );
  }
}

function protectUrls() {
  function visit(node: HtmlTree | HtmlNode) {
    if (node.type === "element") {
      const props = node.properties;
      if (node.tagName === "img" && props.src != null) {
        props.dataSource = props.src;
        delete props.src;
      }
      if (node.tagName === "a" && !linkKind(String(props.href ?? "")))
        delete props.href;
    }
    if ("children" in node) node.children.forEach(visit);
  }
  return (tree: HtmlTree) => visit(tree);
}

const processor = markdownParser()
  .use(remarkRehype, { footnoteLabel: "脚注", footnoteBackLabel: "返回正文" })
  .use(protectUrls)
  .use(rehypeSanitize, schema)
  .use(rehypeStringify);

function slug(text: string) {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
      .replace(/\s+/g, "-") || "section"
  );
}

export function renderMarkdown(source: string) {
  const { frontMatter, body } = splitFrontMatter(source);
  const tree = markdownParser.parse(body);
  const headings = scanMarkdownHeadings(body, tree);
  // GFM emits only referenced definitions. Keep orphan notes visible as source.
  const refs = new Set<string>();
  function collect(node: MarkdownNode) {
    if (node.type === "footnoteReference") refs.add(node.identifier);
    if ("children" in node) node.children.forEach(collect);
  }
  tree.children.forEach(collect);
  tree.children = tree.children.map((node) =>
    node.type === "footnoteDefinition" && !refs.has(node.identifier)
      ? {
          type: "code",
          value: body.slice(
            node.position?.start.offset,
            node.position?.end.offset,
          ),
        }
      : node,
  );
  remarkLooseImage()(tree);
  joinSplitHtml(tree);
  prepare(tree, body);
  const hast = processor.runSync(tree);
  const template = document.createElement("template");
  // Keep arrow text unambiguous even in DOM implementations that scan for comment ends.
  template.innerHTML = processor.stringify(hast).replaceAll("-->", "--&gt;");
  const content = template.content;
  const byId = new Map<string, Element>();
  const outline: {
    level: number;
    title: string;
    target: string;
    id: string;
  }[] = [];
  const used = new Set<string>();
  const counters = new Map<string, number>();
  let domIndex = 0;
  // HTML headings are marked separately by the whitelist conversion.
  for (const node of content.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    if (
      node.closest("[data-footnotes]") ||
      node.hasAttribute("data-html-heading")
    )
      continue;
    const base = slug(node.textContent ?? "");
    let n = counters.get(base) ?? 0;
    let key = base;
    while (used.has(key)) key = base + "-" + ++n;
    counters.set(base, n);
    used.add(key);
    node.id = "yw-h-" + key;
    const item = headings[outline.length];
    if (item?.domIndex === domIndex++) {
      outline.push({
        level: item.level,
        title: item.title,
        target: item.target,
        id: node.id,
      });
    }
  }
  for (const el of content.querySelectorAll("[id]")) byId.set(el.id, el);
  const notes = new Map<string, string>();
  for (const ref of content.querySelectorAll<HTMLAnchorElement>(
    "[data-footnote-ref]",
  )) {
    const key = ref.getAttribute("href")!.slice(1);
    if (!notes.has(key)) {
      const note = byId.get(key)?.cloneNode(true) as Element | undefined;
      note
        ?.querySelectorAll("[data-footnote-backref]")
        .forEach((a) => a.remove());
      notes.set(key, note?.textContent?.trim() ?? "");
    }
    ref.title = notes.get(key)!;
  }
  for (const pre of content.querySelectorAll("pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "复制";
    pre.prepend(button);
  }
  return { frontMatter, content, outline, byId };
}
