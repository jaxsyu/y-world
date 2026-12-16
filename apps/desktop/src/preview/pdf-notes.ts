import type { Reader } from "./pdf/reader";

type Notes = Awaited<ReturnType<Reader["notes"]>>;

// Only put the requested plain text into the DOM. No PDF actions, rich
// text, author metadata or editable widgets are mounted in the preview.
function showNote(
  notes: Notes,
  index: number,
  at: number,
  canCopy: boolean,
  signal: AbortSignal,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "pdf-note-dialog";
  dialog.setAttribute("aria-labelledby", "pdf-note-title");
  const title = document.createElement("strong");
  title.id = "pdf-note-title";
  const body = document.createElement("p");
  body.dir = "auto";
  body.tabIndex = 0;
  body.setAttribute("aria-live", "polite");
  if (!canCopy) {
    dialog.classList.add("no-copy");
    dialog.oncopy = (e) => e.preventDefault();
  }
  const buttons = document.createElement("div");
  function button(label: string, click: () => void) {
    const control = document.createElement("button");
    control.textContent = label;
    control.onclick = click;
    buttons.append(control);
    return control;
  }
  const prev = button("上一条", () => display(at - 1));
  const next = button("下一条", () => display(at + 1));
  prev.hidden = next.hidden = notes.length === 1;
  button("关闭", () => dialog.close());
  function display(position: number) {
    at = position;
    title.textContent = `第 ${index + 1} 页 · 便签 ${at + 1} / ${notes.length}`;
    body.textContent = notes[at].text.trim()
      ? notes[at].text
      : "这条便签没有正文。";
    body.scrollTop = 0;
    prev.disabled = at === 0;
    next.disabled = at === notes.length - 1;
  }
  function dispose() {
    signal.removeEventListener("abort", dispose);
    dialog.remove();
  }
  dialog.onclose = dispose;
  dialog.onkeydown = (event) => event.stopPropagation();
  signal.addEventListener("abort", dispose, { once: true });
  dialog.append(title, body, buttons);
  document.body.append(dialog);
  display(at);
  dialog.showModal();
}

export async function loadNotes(
  reader: Reader,
  index: number,
  node: HTMLElement,
  signal: AbortSignal,
) {
  try {
    const notes = await reader.notes(index, signal);
    if (signal.aborted) return;
    // Limit the overlay even on pages with many overlapping annotations.
    // The dialog can still step through every note on the page.
    notes.slice(0, 256).forEach(({ box }, at) => {
      const trigger = document.createElement("button");
      trigger.className = "pdf-note-trigger";
      trigger.title = `查看便签 ${at + 1}`;
      trigger.setAttribute("aria-label", trigger.title);
      trigger.setAttribute("aria-haspopup", "dialog");
      Object.assign(trigger.style, {
        left: (box.x + box.width / 2) * 100 + "%",
        top: (box.y + box.height / 2) * 100 + "%",
        width: box.width * 100 + "%",
        height: box.height * 100 + "%",
      });
      trigger.onpointerdown = (event) => event.stopPropagation();
      trigger.onclick = () =>
        showNote(notes, index, at, reader.canCopy, signal);
      node.append(trigger);
    });
  } catch {
    if (!signal.aborted) node.title = "此页便签正文无法读取";
  }
}
