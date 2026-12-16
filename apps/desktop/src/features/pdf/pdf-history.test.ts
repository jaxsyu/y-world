// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { pdfHistoryShortcut } from "./pdf-history";

function shortcut(
  init: KeyboardEventInit,
  target: HTMLElement = document.createElement("div"),
) {
  const event = new KeyboardEvent("keydown", {
    key: "z",
    metaKey: true,
    cancelable: true,
    ...init,
  });
  let result;
  target.addEventListener(
    "keydown",
    (e) => {
      result = pdfHistoryShortcut(e);
    },
    { once: true },
  );
  target.dispatchEvent(event);
  return result;
}

it("routes only annotation undo and redo shortcuts", () => {
  expect(shortcut({})).toBe("undo");
  expect(
    shortcut({ metaKey: false, ctrlKey: true, shiftKey: true, key: "Z" }),
  ).toBe("redo");
  for (const keys of [
    { metaKey: false },
    { ctrlKey: true },
    { altKey: true },
    { key: "s" },
    { isComposing: true },
  ]) {
    expect(shortcut(keys)).toBeUndefined();
  }
});
it("leaves text editing, consumed shortcuts and modal dialogs alone", () => {
  for (const tag of ["input", "textarea", "select"])
    expect(shortcut({}, document.createElement(tag))).toBeUndefined();
  const field = document.createElement("div");
  field.setAttribute("role", "textbox");
  expect(shortcut({}, field)).toBeUndefined();
  const target = document.createElement("div");
  target.addEventListener("keydown", (e) => e.preventDefault());
  expect(shortcut({}, target)).toBeUndefined();
  const modal = document.createElement("dialog");
  document.body.append(modal);
  modal.showModal();
  try {
    expect(shortcut({})).toBeUndefined();
  } finally {
    modal.remove();
  }
});
