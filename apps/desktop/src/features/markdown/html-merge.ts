import { $remark } from "@milkdown/kit/utils";
import { joinSplitHtml } from "@/core/html-merge";
export { joinSplitHtml } from "@/core/html-merge";

export const htmlMergePlugin = $remark(
  "yworldHtmlMerge",
  () => () => (tree) => {
    joinSplitHtml(tree);
  },
);
