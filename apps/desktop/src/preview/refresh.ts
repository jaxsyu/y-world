import { invoke } from "@tauri-apps/api/core";
import { renderMarkdown } from "./render";

export type Change = { kind: "content"; revision: string; text: string };
type Reply = Change | { kind: "unchanged" | "confirmed" | "retry" };

// An outline jump leaves the target just inside the scroll padding.
// Keep the preceding headings in order in case this one disappears.
export function position(main: HTMLElement) {
  const top = main.getBoundingClientRect().top;
  const inset = parseFloat(getComputedStyle(main).scrollPaddingTop) || 0;
  const ids: string[] = [];
  let offset = 0;
  for (const el of main.querySelectorAll('article [id^="yw-h-"]')) {
    const y = el.getBoundingClientRect().top - top;
    if (y > inset + 1) break;
    ids.push(el.id);
    offset = y;
  }
  const extent = main.scrollHeight - main.clientHeight;
  return { ids, offset, progress: extent > 0 ? main.scrollTop / extent : 0 };
}

export function restore(
  main: HTMLElement,
  before: ReturnType<typeof position>,
  byId: Map<string, Element>,
  signal: AbortSignal,
) {
  const anchor = before.ids
    .reverse()
    .map((id) => byId.get(id))
    .find(Boolean);
  const adjust = () => {
    const extent = Math.max(0, main.scrollHeight - main.clientHeight);
    const target = anchor
      ? main.scrollTop +
        anchor.getBoundingClientRect().top -
        main.getBoundingClientRect().top -
        before.offset
      : extent * before.progress;
    main.scrollTop = Math.max(0, Math.min(extent, target));
  };
  adjust();
  // Images and deferred renderers can change the height after the DOM swap.
  // Yield immediately on user intent rather than pulling the reader back.
  const observer = new ResizeObserver(adjust);
  const input = new AbortController();
  const stop = () => {
    observer.disconnect();
    input.abort();
    signal.removeEventListener("abort", stop);
  };
  observer.observe(main.firstElementChild!);
  for (const event of ["wheel", "pointerdown", "touchstart", "keydown"])
    document.addEventListener(event, stop, {
      signal: input.signal,
      capture: true,
      passive: true,
    });
  signal.addEventListener("abort", stop, { once: true });
}

interface Options {
  fileId: string;
  revision?: string;
  signal: AbortSignal;
  paused: () => boolean;
  main: HTMLElement;
  mount: (
    result: ReturnType<typeof renderMarkdown>,
    revision: string,
  ) => AbortSignal;
  warning: (text: string) => void;
}

export function watch({
  fileId,
  revision,
  signal,
  paused,
  main,
  mount,
  warning,
}: Options) {
  let timer: number;
  const active = () => !signal.aborted && !paused();
  const request = (action: "check" | "confirm", version?: string) =>
    invoke<Reply>("preview_refresh", { fileId, action, revision: version });
  async function tick() {
    let delay = 1000;
    try {
      if (!active()) return;
      const next = await request("check", revision);
      if (!active()) return;
      if (next.kind === "retry") {
        delay = 250;
        return;
      }
      if (next.kind === "unchanged") {
        warning("");
        return;
      }
      if (next.kind !== "content") return;
      const prepared = renderMarkdown(next.text);
      const check = await request("confirm", next.revision);
      if (!active()) return;
      if (check.kind !== "confirmed") {
        delay = 250;
        return;
      }
      const before = position(main);
      warning("");
      const content = mount(prepared, next.revision);
      revision = next.revision;
      restore(main, before, prepared.byId, content);
    } catch (reason) {
      if (active())
        warning(
          reason === "encoding"
            ? "文件不是有效的 UTF-8，恢复后将自动刷新"
            : "暂时无法更新文件，请检查是否已移动、删除或不可读",
        );
    } finally {
      if (!signal.aborted) timer = window.setTimeout(tick, delay);
    }
  }
  timer = window.setTimeout(tick, 1000);
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
}
