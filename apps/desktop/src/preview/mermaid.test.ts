// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { renderMarkdown } from "./render";
import { scheduleExtensions } from "./extensions";
import { diagrams } from "./mermaid";
import { drawDiagram } from "./diagram-render";

vi.mock("./diagram-render", () => ({ drawDiagram: vi.fn() }));
const draw = vi.mocked(drawDiagram);
afterEach(() => {
  document.body.replaceChildren();
  draw.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount() {
  const controller = new AbortController();
  const { signal } = controller;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let callback!: IntersectionObserverCallback;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(fn: IntersectionObserverCallback) {
        callback = fn;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue();
  const root = document.createElement("article");
  const { content, extensions, copies } = renderMarkdown(
    ["A", "B"]
      .map((name) => "```mermaid\ngraph LR\n" + name + "-->C\n```")
      .join("\n\n"),
  );
  document.body.append(root);
  root.append(content);
  const update = (change: () => void) => change();
  scheduleExtensions(root, extensions, signal, update, {
    mermaid: async () => diagrams(signal, dark, update),
  });
  await vi.waitFor(() =>
    expect(root.querySelectorAll("figure")).toHaveLength(2),
  );
  const [a, b] = root.querySelectorAll("figure");
  function see(...items: Element[]) {
    callback(
      items.map(
        (target) =>
          ({ target, isIntersecting: true }) as IntersectionObserverEntry,
      ),
      {} as IntersectionObserver,
    );
  }
  return { a, b, controller, copies, dark, disconnect, see };
}

it("renders only visible panels and keeps original source, zoom, full window and copy controls independent", async () => {
  const { a, b, controller, copies, see } = await mount();
  draw.mockResolvedValue("data:image/svg+xml,ok");
  expect(draw).not.toHaveBeenCalled();
  see(b);
  await vi.waitFor(() => expect(b.querySelector("img")).toBeTruthy());
  expect(draw).toHaveBeenCalledOnce();
  expect(draw.mock.calls[0][0]).toContain("B-->C");
  const press = (label: string) =>
    b.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
  press("放大图表");
  expect(b.textContent).toContain("120%");
  press("复位");
  expect(b.textContent).toContain("100%");
  press("源码");
  expect(b.querySelector("pre")?.hidden).toBe(false);
  press("图表");
  expect(b.querySelector("pre")?.hidden).toBe(true);
  expect(copies.get(b.querySelector("button:last-child")!)).toBe(
    "graph LR\nB-->C",
  );
  expect(a.querySelector("pre")?.hidden).toBe(false);
  press("全屏");
  expect(b.classList.contains("expanded")).toBe(true);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(b.classList.contains("expanded")).toBe(false);
  controller.abort();
});

it("serializes visible jobs, reports parser errors as text and continues", async () => {
  const { a, b, see, controller } = await mount();
  let fail!: () => void;
  draw
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error("bad <img src=x>"));
        }),
    )
    .mockResolvedValueOnce("data:image/svg+xml,ok");
  see(a, b);
  expect(draw).toHaveBeenCalledOnce();
  fail();
  await vi.waitFor(() => expect(b.querySelector("img")).toBeTruthy());
  expect(a.querySelector("img")).toBeNull();
  expect(a.textContent).toContain("bad <img src=x>");
  expect(a.querySelector("pre")?.hidden).toBe(false);
  controller.abort();
});

it("discards stale theme and page results and releases the visibility observer", async () => {
  const { a, controller, disconnect, dark, see } = await mount();
  const finish: Array<(value: string) => void> = [];
  draw.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
  see(a);
  Object.defineProperty(dark, "matches", { value: true });
  dark.dispatchEvent(new Event("change"));
  finish[0]("data:image/svg+xml,old");
  await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
  expect(draw.mock.calls[1][1]).toBe(true);
  expect(a.querySelector("img")).toBeNull();
  controller.abort();
  finish[1]("data:image/svg+xml,new");
  await Promise.resolve();
  expect(a.querySelector("img")).toBeNull();
  expect(disconnect).toHaveBeenCalledOnce();
});
