// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { renderOutline } from "./outline";

it("preserves heading numbers, folds branches independently and jumps by id", () => {
  const host = document.createElement("nav");
  const jump = vi.fn();
  const title = "M0：技术验证与工程基础".repeat(8);
  renderOutline(
    host,
    [
      { level: 1, id: "a", title: "项目" },
      { level: 2, id: "b", title: "1. 目标" },
      { level: 4, id: "c", title },
      { level: 2, id: "d", title: "1. 目标" },
    ],
    jump,
  );
  expect(host.textContent).toBe("项目1. 目标" + title + "1. 目标");
  const toggles = host.querySelectorAll<HTMLButtonElement>("[aria-expanded]");
  expect(toggles).toHaveLength(2);
  const child = toggles[1]!.parentElement!.querySelector("ul")!;
  toggles[1]!.click();
  expect(toggles[1]!.getAttribute("aria-expanded")).toBe("false");
  expect(child.hidden).toBe(true);
  toggles[0]!.click();
  toggles[0]!.click();
  expect(child.hidden).toBe(true);
  toggles[1]!.click();
  expect(child.hidden).toBe(false);
  expect(jump).not.toHaveBeenCalled();
  const links = host.querySelectorAll<HTMLButtonElement>("button[title]");
  expect(links[2]!.title).toBe(title);
  links[2]!.click();
  links[3]!.click();
  expect(jump.mock.calls).toEqual([["c"], ["d"]]);
  expect(host.querySelectorAll("[aria-current]")).toHaveLength(1);
  expect(host.querySelector("[aria-current]")).toBe(links[3]);
});
