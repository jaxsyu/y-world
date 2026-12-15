// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { scheduleExtensions, type Source } from "./extensions";
import { renderMarkdown } from "./render";

afterEach(() => document.body.replaceChildren());

function mount(source: string) {
  const root = document.createElement("article");
  const { content, extensions, copies } = renderMarkdown(source);
  root.append(content);
  document.body.append(root);
  const page = new AbortController();
  const update = vi.fn((change: () => void) => change());
  const buttons = [...root.querySelectorAll("button")];
  return { root, extensions, copies, page, update, buttons };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: () => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it("classifies only matching blocks and keeps independent source in footnote order", () => {
  const { extensions, buttons, copies } = mount(
    [
      "行内 $x$[^n]",
      "[^n]:\n    ```ts\n    footnote\n    ```",
      "```mermaid\nA-->B\n```",
      "```LaTeX\nx^2\n```",
      "```C++ title\nfoo\n\n```",
      "    plain",
    ].join("\n\n"),
  );
  expect(
    extensions.map(({ input }) => [
      input.kind,
      input.language,
      input.inline,
      input.source,
    ]),
  ).toEqual([
    ["math", "math", true, "$x$"],
    ["mermaid", "mermaid", false, "A-->B"],
    ["math", "latex", false, "x^2"],
    ["code", "c++", false, "foo\n"],
    ["code", "ts", false, "footnote"],
  ]);
  expect(buttons.map((button) => copies.get(button))).toEqual([
    "$x$",
    "A-->B",
    "x^2",
    "foo\n",
    "plain",
    "footnote",
  ]);
});

it("copies inline math with delimiters without intercepting links", () => {
  const { root, extensions, copies, buttons } = mount(
    "行内 $a_b$、$$x+y$$ 和 [公式 $z$](#target)。",
  );
  expect(extensions).toHaveLength(3);
  expect(root.querySelector("a button")).toBeNull();
  expect(root.querySelector("a [data-math]")?.textContent).toBe("$z$");
  extensions[0].target.replaceChildren(document.createElement("span"));
  expect(buttons.map((button) => copies.get(button))).toEqual([
    "$a_b$",
    "$$x+y$$",
  ]);
});

it("skips ordinary documents and loads once per kind, preserving copy through failures and success", async () => {
  const first = deferred<Node>();
  const second = deferred<Node>();
  const render = vi.fn((input: Source) =>
    input.source === "a" ? first.promise : second.promise,
  );
  const code = vi.fn(async () => render);
  const math = vi.fn();
  const plain = mount("正文 `$x$`\n\n    plain");
  scheduleExtensions(
    plain.root,
    plain.extensions,
    plain.page.signal,
    plain.update,
    { code, math },
  );
  expect(code).not.toHaveBeenCalled();
  const { root, page, extensions, buttons, copies, update } = mount(
    "```js\na\n```\n\n```js\nb\n```",
  );
  scheduleExtensions(root, extensions, page.signal, update, { code, math });
  await Promise.resolve();
  expect(render).toHaveBeenCalledTimes(2);
  expect(code).toHaveBeenCalledTimes(1);
  expect(math).not.toHaveBeenCalled();
  expect(buttons.map((b) => copies.get(b))).toEqual(["a", "b"]);
  expect(extensions[0].target.textContent).toBe("a\n");
  second.reject();
  await Promise.resolve();
  expect(root.textContent).toContain("渲染失败");
  expect(extensions[1].target.textContent).toBe("b\n");
  first.resolve(document.createTextNode("enhanced"));
  await Promise.resolve();
  expect(extensions[0].target.textContent).toBe("enhanced");
  expect(buttons.map((b) => copies.get(b))).toEqual(["a", "b"]);
});

it("drops late results after reuse, abort or removal and lets the next version win", async () => {
  const { root, page, extensions, update } = mount("行内 $x$ 与 $y$");
  const stale = deferred<Node>();
  const removed = deferred<Node>();
  const cleanup = vi.fn();
  scheduleExtensions(root, extensions, page.signal, update, {
    math: async () => (_, signal) => {
      signal.addEventListener("abort", cleanup);
      return stale.promise;
    },
  });
  await Promise.resolve();
  page.abort();
  expect(cleanup).toHaveBeenCalledOnce();
  const next = new AbortController();
  scheduleExtensions(root, extensions, next.signal, update, {
    math:
      async () =>
      ({ source }) =>
        source === "$x$"
          ? Promise.resolve(document.createTextNode("current"))
          : removed.promise,
  });
  await Promise.resolve();
  extensions[1].target.remove();
  stale.resolve(document.createTextNode("stale"));
  removed.reject();
  await Promise.resolve();
  expect(update).toHaveBeenCalledOnce();
  expect(root.textContent).toContain("current");
  expect(root.textContent).not.toContain("stale");
});

it("handles failed imports and cancels before a pending import starts rendering", async () => {
  const { root, page, extensions, update } = mount("```mermaid\nA\n```\n\n$z$");
  const load = deferred<() => Promise<Node>>();
  const render = vi.fn();
  scheduleExtensions(root, extensions, page.signal, update, {
    math: async () => {
      throw new Error("failed import");
    },
    mermaid: () => load.promise,
  });
  await Promise.resolve();
  expect(root.textContent).toContain("渲染失败");
  expect(root.textContent).toContain("$z$");
  page.abort();
  load.resolve(render);
  await Promise.resolve();
  expect(render).not.toHaveBeenCalled();
});
