// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { markdownOutlineHeading } from "./markdown-engine";

describe("markdownOutlineHeading", () => {
  it("skips headings rendered inside HTML blocks", () => {
    const root = document.createElement("div");
    root.innerHTML = [
      "<h2>6. HTML 渲染</h2>",
      '<span class="yw-html"><h3>HTML 容器测试</h3></span>',
      "<h2>7. 音频与视频</h2>",
      "<h2>8. Mermaid 图表</h2>",
    ].join("");
    expect(markdownOutlineHeading(root, 0)?.textContent).toBe("6. HTML 渲染");
    expect(markdownOutlineHeading(root, 1)?.textContent).toBe("7. 音频与视频");
    expect(markdownOutlineHeading(root, 2)?.textContent).toBe("8. Mermaid 图表");
  });
});