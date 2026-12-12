import { describe, expect, it } from "vitest";
import {
  classifyMarkdownAsset,
  imageErrorDataUrl,
  passthroughAssetUrl,
  readSingleImgSrc,
} from "./markdown-asset-ref";

describe("markdown asset references", () => {
  it("passes remote and data urls through without rewriting the caller's text", () => {
    const remote = " https://example.com/a b.png ";
    expect(classifyMarkdownAsset(remote)).toBe("remote");
    expect(passthroughAssetUrl(remote)).toBe("https://example.com/a b.png");
    expect(remote).toBe(" https://example.com/a b.png ");
    expect(passthroughAssetUrl("//cdn.example/a.png")).toBe(
      "https://cdn.example/a.png",
    );
    const data = "data:image/png;base64,aaaa";
    expect(passthroughAssetUrl(data)).toBe(data);
  });

  it("rejects active content and leaves local paths for the file service", () => {
    expect(classifyMarkdownAsset("javascript:alert(1)")).toBe("invalid");
    expect(classifyMarkdownAsset("data:text/html,hi")).toBe("invalid");
    expect(classifyMarkdownAsset("")).toBe("invalid");
    expect(classifyMarkdownAsset("./图片/我的 图片.png")).toBe("local");
    expect(classifyMarkdownAsset("../images/red.png")).toBe("local");
    expect(classifyMarkdownAsset("/Users/me/a.png")).toBe("local");
    expect(passthroughAssetUrl("./a.png")).toBeNull();
  });

  it("reads a single html image without treating other html as an image", () => {
    expect(readSingleImgSrc('<img src="./图片/我的 图片.png" alt="a" />')).toBe(
      "./图片/我的 图片.png",
    );
    expect(readSingleImgSrc('<div class="keep">原文</div>')).toBeNull();
    expect(imageErrorDataUrl("无法加载图片")).toMatch(/^data:image\/svg\+xml/);
  });
});
