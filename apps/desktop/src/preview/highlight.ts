import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";
import type { Renderer } from "./extensions";
import type { Language } from "./languages";
import "./highlight.css";

const grammars: Record<Language, () => Promise<{ default: LanguageFn }>> = {
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  python: () => import("highlight.js/lib/languages/python"),
  rust: () => import("highlight.js/lib/languages/rust"),
  java: () => import("highlight.js/lib/languages/java"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  json: () => import("highlight.js/lib/languages/json"),
  xml: () => import("highlight.js/lib/languages/xml"),
  css: () => import("highlight.js/lib/languages/css"),
  sql: () => import("highlight.js/lib/languages/sql"),
  bash: () => import("highlight.js/lib/languages/bash"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
};

const highlighter = hljs.newInstance();
const pending = new Map<Language, Promise<void>>();

function register(language: Language) {
  let task = pending.get(language);
  if (!task) {
    task = grammars[language]()
      .then(({ default: grammar }) => {
        highlighter.registerLanguage(language, grammar);
      })
      .catch((error) => {
        pending.delete(language);
        throw error;
      });
    pending.set(language, task);
  }
  return task;
}

export const highlight: Renderer = async ({ grammar, source }, signal) => {
  if (!grammar) throw new Error("Unsupported code block");
  await register(grammar);
  signal.throwIfAborted();
  // Match the newline added by remark-rehype, without modifying copy data.
  const text = source.replace(/\r\n?/g, "\n") + "\n";
  const result = highlighter.highlight(text, {
    language: grammar,
    ignoreIllegals: true,
  });
  if (result.errorRaised) throw result.errorRaised;
  const template = document.createElement("template");
  template.innerHTML = result.value;
  const fragment = template.content;
  // Nothing but text and token spans may leave the inert template.
  if (fragment.textContent !== text) throw new Error("Code text changed");
  for (const token of fragment.querySelectorAll("*")) {
    if (
      token.localName !== "span" ||
      token.getAttributeNames().some((attr) => attr !== "class")
    )
      throw new Error("Unexpected token markup");
  }
  return (target) => {
    target.classList.add("hljs");
    target.replaceChildren(fragment);
  };
};
