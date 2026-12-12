import { Editor, defaultValueCtx, preserveSourceCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { htmlMergePlugin } from "@/features/markdown/html-merge";
import { linkDefinitionPlugin } from "@/features/markdown/link-definition";
import { looseImagePlugin } from "@/features/markdown/loose-image";

export async function roundTripMarkdown(markdown: string): Promise<string> {
  const editor = await Editor.make()
    .enableView(false)
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown);
      ctx.set(preserveSourceCtx, true);
    })
    .use(commonmark)
    .use(gfm)
    .use(looseImagePlugin)
    .use(htmlMergePlugin)
    .use(linkDefinitionPlugin)
    .create();
  try {
    return editor.action(getMarkdown());
  } finally {
    await editor.destroy();
  }
}
