// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MermaidPreviewLabels } from "./mermaid-preview";

const renderMock = vi.hoisted(() => vi.fn());

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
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
