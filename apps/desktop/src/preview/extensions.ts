import type { Language } from "./languages";

export interface Source {
  readonly kind: "mermaid" | "math" | "code";
  readonly language: string;
  readonly grammar?: Language;
  readonly source: string;
  readonly inline: boolean;
}

export interface Extension {
  target: HTMLElement;
  input: Source;
}

type Mount = (target: HTMLElement) => void;
export type Renderer = (
  input: Source,
  signal: AbortSignal,
) => Promise<Node | Mount>;
type Loaders = Partial<Record<Source["kind"], () => Promise<Renderer>>>;

// Each document owns a signal and a loader cache. Only a synchronous
// mount can access the live target, after checking document ownership.
export function scheduleExtensions(
  root: HTMLElement,
  blocks: Extension[],
  signal: AbortSignal,
  update: (change: () => void) => void,
  loaders: Loaders = {},
) {
  const pending: Partial<Record<Source["kind"], Promise<Renderer>>> = {};
  for (const { target, input } of blocks) {
    const load = loaders[input.kind];
    if (!load) continue;
    const valid = () =>
      !signal.aborted && target.isConnected && root.contains(target);
    const run = async () => {
      if (!valid()) return;
      try {
        const render = await (pending[input.kind] ??= load());
        if (!valid()) return;
        const output = await render(input, signal);
        if (valid())
          update(() => {
            if (typeof output === "function") output(target);
            else target.replaceChildren(output);
          });
      } catch {
        if (!valid()) return;
        const error = document.createElement("span");
        error.className = "image-error";
        error.textContent = " 渲染失败，已保留源码";
        update(() => target.after(error));
      }
    };
    void run();
  }
}
