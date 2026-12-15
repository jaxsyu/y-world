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
  scanTags,
} from "@/features/markdown/html-policy";

import type { Extension } from "./extensions";
import { codeLanguage } from "./languages";
import { inlineMath, prepareMath } from "./math";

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
      "dataMath",
      "dataCodeIndex",
      "dataOutline",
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

function literal(value: string, block: boolean): MarkdownNode {
  return {
    type: "text",
    value: "",
    data: {
      hName: block ? "div" : "span",
      hProperties: { dataHtmlSource: true },
      hChildren: [{ type: "text", value }],
    },
  };
}

function htmlChildren(safe: NonNullable<ReturnType<typeof buildSafeHtml>>) {
  for (const { element, src } of safe.media)
    element.setAttribute("dataSource", src);
  return Array.from(safe.fragment.childNodes, toHast);
}

function fragment(value: string, block: boolean): MarkdownNode {
  const safe = buildSafeHtml(value, true);
  if (!safe) return literal(value, block);
  return {
    type: "text",
    value: "",
    data: { hName: block ? "div" : "span", hChildren: htmlChildren(safe) },
  };
}

// Pair only actual HTML nodes. Text in code, attributes and comments cannot
// close a container. A pair is a candidate, never permission to emit HTML.
function htmlPairs(nodes: MarkdownNode[]) {
  const stack: { name: string; index: number }[] = [];
  const pairs = new Map<number, number>();
  nodes.forEach((node, index) => {
    if (node.type !== "html") return;
    for (const tag of scanTags(node.value) ?? []) {
      if (tag.closing) {
        const open = stack.at(-1);
        if (open?.name !== tag.name) continue;
        stack.pop();
        if (index !== open.index) pairs.set(open.index, index);
      } else if (!tag.selfClosing) stack.push({ name: tag.name, index });
    }
  });
  return pairs;
}

type Parent = Extract<MarkdownTree | MarkdownNode, { children: unknown }>;
function prepare(parent: Parent, body: string, math: boolean) {
  const block = [
    "root",
    "blockquote",
    "listItem",
    "footnoteDefinition",
  ].includes(parent.type);
  const nodes: MarkdownNode[] = parent.children;
  const pairs = htmlPairs(nodes);
  const out: MarkdownNode[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.type !== "html") {
      if ("children" in node) prepare(node, body, math);
      out.push(node);
      continue;
    }
    const end = pairs.get(i);
    const last = end == null ? undefined : nodes[end];
    const start = node.position?.start.offset;
    if (end == null || last?.type !== "html" || start == null) {
      if (
        /^<script(?:\s|>)/i.test(node.value) &&
        !/<\/script\s*>/i.test(node.value) &&
        start != null
      ) {
        out.push(
          literal(body.slice(start, nodes.at(-1)?.position?.end.offset), block),
        );
        break;
      }
      out.push(fragment(node.value, block));
      continue;
    }
    const raw = body.slice(start, last.position?.end.offset);
    const tag = readInlineHtmlTag(node.value);
    const safe = buildSafeHtml(node.value + last.value, true);
    const el = safe?.fragment.firstElementChild;
    // Keep the inner Markdown tree, including its source positions. Rebuild
    // only complete whitelist shells with an unambiguous insertion point.
    if (
      safe &&
      el &&
      safe.fragment.childNodes.length === 1 &&
      last.value.trim().toLowerCase() === "</" + el.localName + ">" &&
      (block
        ? ["details", "div"].includes(el.localName)
        : tag?.role === "open" && tag.tag === el.localName)
    ) {
      const [shell] = htmlChildren(safe);
      if (shell.type !== "element") throw new Error("invalid HTML shell");
      const children = nodes.slice(i + 1, end);
      for (const child of shell.children.reverse()) {
        if (child.type === "element")
          children.unshift({
            type: "text",
            value: "",
            data: {
              hName: child.tagName,
              hProperties: child.properties,
              hChildren: child.children,
            },
          });
        else if (child.type === "text" && child.value.trim())
          children.unshift({ type: "text", value: child.value });
      }
      const wrapper: Parent = block
        ? {
            type: "blockquote",
            children: children as Extract<
              MarkdownNode,
              { type: "blockquote" }
            >["children"],
          }
        : {
            type: "emphasis",
            children: children as Extract<
              MarkdownNode,
              { type: "emphasis" }
            >["children"],
          };
      wrapper.data = { hName: shell.tagName, hProperties: shell.properties };
      prepare(wrapper, body, math);
      out.push(wrapper);
    } else {
      // Never reinterpret Markdown (in particular inline or fenced code)
      // as HTML when the shell was rejected or the split was ambiguous.
      const htmlOnly = nodes
        .slice(i + 1, end)
        .every((child) => child.type === "html");
      out.push(htmlOnly ? fragment(raw, block) : literal(raw, block));
    }
    i = end;
  }
  parent.children = block && math ? prepareMath(out, body) : out;
  if (
    math &&
    (parent.type === "heading" ||
      parent.type === "emphasis" ||
      parent.type === "strong" ||
      parent.type === "delete" ||
      parent.type === "tableCell" ||
      parent.type === "link" ||
      parent.type === "linkReference")
  )
    parent.children = inlineMath(parent.children, body);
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
  // A rejected container can turn Markdown headings into literal text.
  // Keep the original shared ordinals for all surviving heading nodes.
  const targets = new Map(headings.map((h) => [h.offset, h.target]));
  joinSplitHtml(tree);
  prepare(tree, body, body.includes("$") || body.includes("\\["));
  remarkLooseImage()(tree);
  // GFM emits only referenced definitions. Keep orphan notes visible as source.
  const refs = new Set<string>();
  function collect(node: MarkdownNode) {
    if (node.type === "heading" && node.position?.start.offset != null) {
      const { offset, column } = node.position.start;
      const target = targets.get(offset - column + 1);
      if (target != null) node.data = { hProperties: { dataOutline: target } };
    }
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
  // GFM moves footnotes. Carry an index through the sanitizer rather than
  // relying on DOM order or reconstructing source after highlighting.
  const sources: { value: string; lang?: string | null }[] = [];
  function indexSource(node: MarkdownNode) {
    const data = node.data;
    if (node.type === "code") {
      node.data = { hProperties: { dataCodeIndex: sources.push(node) - 1 } };
    } else if (data?.hProperties?.dataMath) {
      const text = data.hChildren?.[0];
      if (text?.type === "text")
        data.hProperties.dataCodeIndex =
          sources.push({ value: text.value }) - 1;
    } else if ("children" in node) node.children.forEach(indexSource);
  }
  tree.children.forEach(indexSource);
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
    const target = node.getAttribute("data-outline");
    node.removeAttribute("data-outline");
    const item = target == null ? undefined : headings[Number(target)];
    if (item) {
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
  const copies = new WeakMap<Element, string>();
  const extensions: Extension[] = [];
  for (const target of content.querySelectorAll<HTMLElement>(
    "[data-code-index]",
  )) {
    const { value: source, lang } = sources[Number(target.dataset.codeIndex)];
    delete target.dataset.codeIndex;
    if (target.hasAttribute("data-math")) {
      // Keep links navigable. Elsewhere the formula itself copies its original
      // Markdown, even if typesetting is still pending or fails.
      if (!target.closest("a,button")) {
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "inline-math";
        copy.title = "复制公式源码";
        copies.set(copy, source);
        target.replaceWith(copy);
        copy.append(target);
      }
      extensions.push({
        target,
        input: {
          kind: "math",
          language: "math",
          source,
          inline: true,
        },
      });
      continue;
    }
    const pre = target.parentElement!;
    if (lang) {
      const language = lang.toLowerCase();
      const kind =
        language === "mermaid"
          ? "mermaid"
          : language === "math" || language === "latex"
            ? "math"
            : "code";
      const grammar =
        kind === "code" ? codeLanguage(language, source) : undefined;
      if (kind !== "code" || grammar) {
        extensions.push({
          target,
          input: { kind, language, grammar, source, inline: false },
        });
      }
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "复制";
    copies.set(button, source);
    pre.prepend(button);
  }
  return { frontMatter, content, outline, byId, copies, extensions };
}
