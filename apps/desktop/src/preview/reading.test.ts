// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { scheduleExtensions } from "./extensions";
import { clearMatches, findMatches } from "./find";
import { renderMarkdown } from "./render";
import { highlight } from "./highlight";
import { typeset } from "./typeset";

vi.hoisted(() =>
  Object.defineProperty(document, "compatMode", {
    value: "CSS1Compat",
    configurable: true,
  }),
);
afterEach(() => document.body.replaceChildren());

function preview(source: string) {
  const { content, copies, extensions } = renderMarkdown(source);
  const root = document.createElement("article");
  root.append(content);
  document.body.append(root);
  const code = vi.fn(async () => highlight);
  const math = vi.fn(async () => typeset);
  const update = vi.fn((publish: () => void) => publish());
  scheduleExtensions(root, extensions, new AbortController().signal, update, {
    code,
    math,
  });
  const copied = () =>
    Array.from(root.querySelectorAll("button"), (b) => copies.get(b));
  const ready = () =>
    vi.waitFor(() => expect(update).toHaveBeenCalledTimes(extensions.length));
  return { root, code, math, copied, ready };
}

const fence = (lang: string, source: string) =>
  ["~~~" + lang, source, "~~~"].join("\n");

it("typesets inline, block, multiline and fenced math while preserving the delimiters for copying", async () => {
  const block =
    "$$\n\\begin{aligned}\na &= b \\\\\n\nc &= d\n\\end{aligned}\n$$";
  const latex = "\\sum_{i=1}^n i";
  const { root, copied, ready, code } = preview(
    [
      "前 $a^2$ 与 $$b_1$$ 后。",
      block,
      "\\[\\frac{1}{2}\\]",
      fence("LaTeX", latex),
      fence("math", "x+y"),
    ].join("\n\n"),
  );
  const before = copied();
  await ready();
  expect(code).not.toHaveBeenCalled();
  expect(root.querySelectorAll(".katex")).toHaveLength(6);
  expect(root.querySelectorAll(".katex-display")).toHaveLength(4);
  expect(root.querySelector("annotation")?.textContent).toBe("a^2");
  expect(copied()).toEqual([
    "$a^2$",
    "$$b_1$$",
    block,
    "\\[\\frac{1}{2}\\]",
    latex,
    "x+y",
  ]);
  expect(copied()).toEqual(before);
  expect(findMatches(root, "a^2").matches).toHaveLength(0);
  expect(findMatches(root, "前  与").matches).toHaveLength(0);
  expect(root.querySelector(".katex mark")).toBeNull();
});

it("isolates bad syntax, oversized formulas and untrusted commands without creating links or images", async () => {
  const invalid = [
    "\\frac{1}{",
    "\\href{https://example.invalid}{link}",
    "\\includegraphics{https://example.invalid/a.png}",
    "\\htmlClass{hi}{x}",
    "a".repeat(16_001),
  ];
  const { root, copied, ready } = preview(
    [
      "错误 $\\badcommand{x}$ 后",
      ...invalid.map((x) => fence("latex", x)),
      "正确 $x$。",
    ].join("\n\n"),
  );
  await ready();
  expect(root.querySelectorAll(".image-error")).toHaveLength(6);
  expect(root.querySelectorAll(".katex")).toHaveLength(1);
  expect(root.querySelector("a,img,.hi,script")).toBeNull();
  expect(copied()).toEqual(["$\\badcommand{x}$", ...invalid, "$x$"]);
  expect(findMatches(root, "badcommand").matches).toHaveLength(1);
});

it("does not request a renderer for prices, escaped dollars, inline code, or unsupported and oversized fences", () => {
  const { code, math, copied } = preview(
    [
      "价格 $5 and $10、\\$8、`$x$`",
      fence("", "plain"),
      fence("constructor", "demo"),
      fence("txt", "$x$"),
      fence("js", "a".repeat(50_001)),
    ].join("\n\n"),
  );
  expect(code).not.toHaveBeenCalled();
  expect(math).not.toHaveBeenCalled();
  expect(copied()).toHaveLength(4);
});

it("highlights only inert code, supports cross-token find and retains original copy text", async () => {
  const ts = "const answer: number = 42;\n";
  const html = '<script>alert(1)</script>\n<img src="bad" onerror="alert(1)">';
  const { root, copied, ready, math } = preview(
    [fence("TS", ts), fence("html", html)].join("\n\n"),
  );
  await ready();
  expect(math).not.toHaveBeenCalled();
  expect(root.querySelector("img,script,[onerror]")).toBeNull();
  expect(root.querySelectorAll(".hljs")).toHaveLength(2);
  expect(root.querySelector("code")?.textContent).toBe(ts + "\n");
  const original = root.innerHTML;
  const { matches } = findMatches(root, "const answer: number");
  expect(matches).toHaveLength(1);
  expect(matches[0].length).toBeGreaterThan(1);
  expect(copied()).toEqual([ts, html]);
  clearMatches(root);
  expect(root.innerHTML).toBe(original);
});

it("registers the supported grammars and common aliases independently", async () => {
  const examples = {
    js: "const x = 1;",
    tsx: "let x: number = 1;",
    py: "return True",
    rs: "fn main() {}",
    java: "class Note {}",
    c: "int x = 1;",
    "c++": "auto x = 1;",
    json: '{"key":true}',
    html: "<div>text</div>",
    css: ".title {color:red}",
    sql: "SELECT * FROM notes",
    shell: 'echo "hello"',
    yml: "key: true",
  };
  const { root, ready, copied } = preview(
    Object.entries(examples)
      .map(([lang, value]) => fence(lang, value))
      .join("\n\n"),
  );
  await ready();
  expect(root.querySelectorAll("code.hljs:has(span)")).toHaveLength(
    Object.keys(examples).length,
  );
  expect(copied()).toEqual(Object.values(examples));
});
