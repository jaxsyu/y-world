import katex from "katex";
import "katex/dist/katex.min.css";
import type { Renderer } from "./extensions";
import "./typeset.css";

function expression(source: string) {
  const value = source.trim();
  if (value.startsWith("\\[") && value.endsWith("\\]"))
    return value.slice(2, -2);
  if (value.startsWith("$$") && value.endsWith("$$")) return value.slice(2, -2);
  if (value.startsWith("$") && value.endsWith("$")) return value.slice(1, -1);
  return source;
}

export const typeset: Renderer = async ({ source, inline }) => {
  if (source.length > 16_000) throw new Error("Formula too long");
  const tex = expression(source);
  if (!tex.trim()) throw new Error("Empty formula");
  const output = document.createElement("span");
  let blocked = false;
  katex.render(tex, output, {
    displayMode: !inline,
    throwOnError: true,
    strict: "ignore",
    trust: () => {
      blocked = true;
      return false;
    },
    maxSize: 20,
    maxExpand: 500,
  });
  if (blocked) throw new Error("Untrusted formula command");
  return output;
};
