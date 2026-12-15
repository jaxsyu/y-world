// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MermaidPreviewLabels } from "./mermaid-preview";

const renderMock = vi.hoisted(() => vi.fn());
const initializeMock = vi.hoisted(() => vi.fn());

vi.mock("mermaid", () => ({
  default: {
    initialize: initializeMock,
    render: (...args: unknown[]) => renderMock(...args),
  },
}));

const labels: MermaidPreviewLabels = {
  loading: "正在渲染图表…",
  failure: "图表无法渲染",
  layoutStack: "上下排列",
  layoutSide: "左右并排",
  fullscreen: "全屏",
  zoomIn: "放大",
  zoomOut: "缩小",
  zoomReset: "重置",
};

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("mermaid preview", () => {
  afterEach(() => {
    renderMock.mockReset();
    initializeMock.mockClear();
    delete document.documentElement.dataset.theme;
    document.body.replaceChildren();
  });

  it("returns null for other languages", async () => {
    const { renderMermaidPreview } = await import("./mermaid-preview");
    expect(
      renderMermaidPreview("js", "var a = 1", labels, () => {}),
    ).toBeNull();
  });

  it("publishes the diagram and toolbar after mermaid resolves", async () => {
    renderMock.mockResolvedValue({ svg: "<svg class='diagram'></svg>" });
    const { renderMermaidPreview } = await import("./mermaid-preview");
    const applied: string[] = [];
    const host = renderMermaidPreview(
      "mermaid",
      "flowchart TD\nA-->B",
      labels,
      (html) => applied.push(html),
    );
    expect(host?.textContent).toBe(labels.loading);
    await flush();
    const html = applied.at(-1) ?? "";
    expect(initializeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        securityLevel: "strict",
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      }),
    );
    expect(html).toContain("<svg");
    expect(html).toContain('data-yw-mermaid-action="zoom-in"');
    expect(html).toContain("左右并排");
    expect(html).toContain("全屏");
  });

  it("includes the parser error text when mermaid fails", async () => {
    renderMock.mockRejectedValue(new Error("Parse error on line 2"));
    const { renderMermaidPreview } = await import("./mermaid-preview");
    const applied: string[] = [];
    renderMermaidPreview("mermaid", "flowchart TD\nA --", labels, (html) =>
      applied.push(html),
    );
    await flush();
    const html = applied.at(-1) ?? "";
    expect(html).toContain("图表无法渲染");
    expect(html).toContain("Parse error on line 2");
    expect(html).not.toContain("<svg");
  });

  it("uses the preview palette and preserves the view of each identical diagram", async () => {
    const { renderMermaidPreview, refreshMermaidTheme } =
      await import("./mermaid-preview");
    document.documentElement.dataset.theme = "dark";
    renderMock.mockImplementation(async (id: string) => ({
      svg: `<svg id="${id}"></svg>`,
    }));
    const blocks = [1.1, 1.5].map((scale) => {
      const block = document.createElement("div");
      block.className = "milkdown-code-block";
      block.dataset.ywMermaidScale = String(scale);
      block.dataset.ywMermaidX = "12";
      document.body.append(block);
      renderMermaidPreview("mermaid", "flowchart TD\nA-->B", labels, (html) => {
        queueMicrotask(() => {
          block.innerHTML = html;
        });
      });
      return block;
    });
    await flush();
    expect(initializeMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "dark" }),
    );
    refreshMermaidTheme(document.body);
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(2);
    document.documentElement.dataset.theme = "light";
    refreshMermaidTheme(document.body);
    await flush();
    expect(initializeMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "default" }),
    );
    expect(
      blocks.map((b) => b.querySelector(".yw-mermaid-percent")?.textContent),
    ).toEqual(["110%", "150%"]);
    expect(
      blocks[0].querySelector(".yw-mermaid-stage")?.getAttribute("style"),
    ).toContain("translate(12px, 0px) scale(1.1)");
    document.documentElement.dataset.theme = "dark";
    refreshMermaidTheme(document.body);
    blocks[0].replaceChildren();
    await flush();
    expect(blocks[0].childElementCount).toBe(0);
    expect(renderMock).toHaveBeenCalledTimes(5);
  });

  it("does not publish a previous theme when the appearance changes mid-render", async () => {
    const { renderMermaidPreview } = await import("./mermaid-preview");
    const applied: string[] = [];
    renderMock.mockImplementationOnce(async () => {
      document.documentElement.dataset.theme = "dark";
      return { svg: "<svg id='light'></svg>" };
    });
    renderMock.mockResolvedValueOnce({ svg: "<svg id='dark'></svg>" });
    renderMermaidPreview("mermaid", "flowchart LR\nA-->B", labels, (html) =>
      applied.push(html),
    );
    await flush();
    expect(initializeMock.mock.calls.map(([config]) => config.theme)).toEqual([
      "default",
      "dark",
    ]);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toContain("id='dark'");
  });

  it("drops a stale render after the same diagram source changes", async () => {
    let resolveFirst: ((value: { svg: string }) => void) | undefined;
    renderMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    renderMock.mockResolvedValue({ svg: "<svg id='next'></svg>" });
    const block = document.createElement("div");
    block.className = "milkdown-code-block";
    const line = document.createElement("div");
    line.className = "cm-line";
    line.textContent = "flowchart TD";
    block.append(line);
    document.body.append(block);

    const { renderMermaidPreview } = await import("./mermaid-preview");
    const first: string[] = [];
    const second: string[] = [];
    renderMermaidPreview("mermaid", "flowchart TD", labels, (html) =>
      first.push(html),
    );
    await flush();
    line.textContent = "flowchart LR";
    renderMermaidPreview("mermaid", "flowchart LR", labels, (html) =>
      second.push(html),
    );
    await flush();
    resolveFirst?.({ svg: "<svg id='old'></svg>" });
    await flush();
    expect(first).toEqual([]);
    expect(second.at(-1)).toContain("next");
  });

  it("leaves scrolling to the document until the user clicks a diagram", async () => {
    const { bindMermaidChrome } = await import("./mermaid-preview");
    const host = document.createElement("div");
    host.innerHTML =
      `<div class="milkdown-code-block"><div class="yw-mermaid-viewport"><div class="yw-mermaid-stage"></div></div></div>`.repeat(
        2,
      );
    document.body.append(host);
    const [first, second] =
      host.querySelectorAll<HTMLElement>(".yw-mermaid-stage");
    const viewport = first.parentElement!;
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 20, 400, 200),
    );
    const wheel = (target: HTMLElement, deltaY = -1) => {
      // happy-dom's WheelEvent omits MouseEvent coordinates.
      const event = new MouseEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: 210,
        clientY: 120,
      });
      Object.defineProperty(event, "deltaY", { value: deltaY });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const unbind = bindMermaidChrome(host);
    expect(wheel(first)).toBe(false);
    expect(first.style.transform).toBe("");
    first.click();
    expect(wheel(first, 0)).toBe(false);
    expect(wheel(first)).toBe(true);
    expect(first.style.transform).toBe("translate(0px, 0px) scale(1.1)");
    expect(wheel(second)).toBe(false);
    second.click();
    expect(wheel(first)).toBe(false);
    expect(wheel(second, 1)).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(wheel(second)).toBe(false);

    first.click();
    viewport.dispatchEvent(new PointerEvent("pointerleave"));
    expect(wheel(first)).toBe(false);
    first.click();
    document.body.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );
    expect(wheel(first)).toBe(false);
    first.click();
    window.dispatchEvent(new Event("blur"));
    expect(wheel(first)).toBe(false);
    first.click();
    unbind();
    expect(viewport.classList.contains("is-selected")).toBe(false);
    expect(wheel(first)).toBe(false);
  });

  it("toggles side-by-side layout and zoom from delegated controls", async () => {
    const { bindMermaidChrome } = await import("./mermaid-preview");
    const host = document.createElement("div");
    host.innerHTML = `<div class="milkdown-code-block"><div class="yw-mermaid"><div class="yw-mermaid-toolbar"><button type="button" data-yw-mermaid-action="layout" data-label-stack="上下排列" data-label-side="左右并排">左右并排</button><button type="button" data-yw-mermaid-action="zoom-in">放大</button></div><div class="yw-mermaid-viewport"><div class="yw-mermaid-stage"></div></div></div></div>`;
    document.body.append(host);
    const unbind = bindMermaidChrome(host);
    const block = host.querySelector(".milkdown-code-block");
    host
      .querySelector("[data-yw-mermaid-action='zoom-in']")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(Number(block?.getAttribute("data-yw-mermaid-scale"))).toBeCloseTo(
      1.2,
    );
    expect(
      host.querySelector(".yw-mermaid-stage")?.getAttribute("style"),
    ).toContain("scale(");
    const layout = host.querySelector("[data-yw-mermaid-action='layout']");
    layout?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(block?.classList.contains("yw-mermaid-side")).toBe(true);
    expect(layout?.textContent).toBe("上下排列");

    const viewport = host.querySelector(".yw-mermaid-viewport");
    viewport?.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 10,
        clientY: 12,
      }),
    );
    viewport?.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        clientX: 28,
        clientY: 40,
      }),
    );
    expect(Number(block?.getAttribute("data-yw-mermaid-x"))).toBeCloseTo(18);
    expect(Number(block?.getAttribute("data-yw-mermaid-y"))).toBeCloseTo(28);
    unbind();
  });
});
