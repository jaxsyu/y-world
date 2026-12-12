import type { NodeViewConstructor } from "@milkdown/kit/prose/view";
import { buildSafeHtml } from "@/features/markdown/html-policy";
import { isVisibleLinkDefinition } from "@/features/markdown/link-definition";
import {
  classifyMarkdownAsset,
  imageErrorDataUrl,
  passthroughAssetUrl,
} from "@/features/markdown/markdown-asset-ref";
import {
  resolveMarkdownAsset,
  writeAssetRelative,
} from "@/services/file-service";

export async function resolveMarkdownImageSrc(
  fileId: string,
  src: string,
  failureMessage: string,
): Promise<string> {
  const passthrough = passthroughAssetUrl(src);
  if (passthrough) {
    return passthrough;
  }
  if (classifyMarkdownAsset(src) === "invalid") {
    return imageErrorDataUrl(failureMessage);
  }
  try {
    const result = await resolveMarkdownAsset(fileId, src);
    if (result.ok && result.loadUrl) {
      return result.loadUrl;
    }
  } catch {
    return imageErrorDataUrl(failureMessage);
  }
  return imageErrorDataUrl(failureMessage);
}

export async function uploadMarkdownImage(
  fileId: string,
  file: File,
): Promise<string> {
  const base =
    file.name.split(/[/\\]/).pop()?.replaceAll("\0", "").trim() || "image.png";
  const relative = `assets/${crypto.randomUUID()}-${base}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  await writeAssetRelative(fileId, relative, bytes);
  return `./${relative}`;
}

export function htmlNodeView(
  fileId: string,
  failureMessage: string,
): NodeViewConstructor {
  return (node) => {
    const value = String(node.attrs.value ?? "");
    const dom = document.createElement("span");
    dom.dataset.type = "html";
    dom.dataset.value = value;
    const built = buildSafeHtml(value);
    if (!built) {
      dom.textContent = value;
      if (isVisibleLinkDefinition(value)) {
        dom.classList.add("yw-link-def");
      }
      return { dom, ignoreMutation: () => true };
    }
    dom.className = "yw-html";
    dom.contentEditable = "false";
    dom.append(built.fragment);
    for (const media of built.media) {
      void resolveMarkdownImageSrc(fileId, media.src, failureMessage).then(
        (url) => {
          media.element.src = url;
          if (
            media.element instanceof HTMLImageElement &&
            url.startsWith("data:image/svg+xml")
          ) {
            media.element.dataset.ywImageError = "1";
          }
        },
      );
    }
    return {
      dom,
      ignoreMutation: () => true,
      stopEvent: (event) => {
        const target = event.target;
        return (
          target instanceof Element &&
          Boolean(
            target.closest("video, audio, details, summary, iframe, button"),
          )
        );
      },
    };
  };
}
