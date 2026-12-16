// Only route annotation shortcuts. Binding the viewer's entire command set
// would also take over app shortcuts such as save, print and find.
export function pdfHistoryShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.metaKey === event.ctrlKey ||
    event.key.toLowerCase() !== "z" ||
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          (node.isContentEditable ||
            node.matches('input, textarea, select, [role="textbox"]')),
      ) ||
    document.querySelector('dialog[open], [role="dialog"]:not([hidden])')
  )
    return;
  return event.shiftKey ? "redo" : "undo";
}
