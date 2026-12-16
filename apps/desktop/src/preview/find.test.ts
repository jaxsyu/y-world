// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { clearMatches, findMatches, matchLimit } from "./find";

it("wraps across inline elements and restores the original DOM", () => {
  const root = document.createElement("article");
  root.innerHTML =
    '<p>A<strong>b</strong><a href="#c">C</a>abc</p><p>ab</p><p>c</p><mark>.*</mark>';
  const original = root.innerHTML;
  const link = root.querySelector("a");
  const { matches } = findMatches(root, "abc");
  expect(matches.map((m) => m.length)).toEqual([3, 1]);
  expect(findMatches(root, ".*").matches).toHaveLength(1);
  clearMatches(root);
  expect(root.innerHTML).toBe(original);
  expect(root.querySelector("a")).toBe(link);
});
it("caps results without truncating text", () => {
  const root = document.createElement("article");
  root.textContent = "x".repeat(matchLimit + 1);
  const result = findMatches(root, "x");
  expect(result.truncated).toBe(true);
  expect(result.matches.length).toBe(matchLimit);
  clearMatches(root);
  expect(root.textContent).toBe("x".repeat(matchLimit + 1));
});
