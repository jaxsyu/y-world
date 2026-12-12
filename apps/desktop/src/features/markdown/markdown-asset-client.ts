import type { NodeViewConstructor } from "@milkdown/kit/prose/view";
import {
  classifyMarkdownAsset,
  imageErrorDataUrl,
  passthroughAssetUrl,
  readSingleImgSrc,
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

export function htmlImageNodeView(
  fileId: string,
  failureMessage: string,
): NodeViewConstructor {
  return (node) => {
    const value = String(node.attrs.value ?? "");
    const dom = document.createElement("span");
    dom.dataset.type = "html";
    dom.dataset.value = value;
    const src = readSingleImgSrc(value);
    if (!src) {
      dom.textContent = value;
      return { dom };
    }
    const img = document.createElement("img");
    img.alt = "";
    dom.append(img);
    void resolveMarkdownImageSrc(fileId, src, failureMessage).then((url) => {
      img.src = url;
      if (url.startsWith("data:image/svg+xml")) {
        img.dataset.ywImageError = "1";
      }
    });
    return { dom, ignoreMutation: () => true };
  };
}
