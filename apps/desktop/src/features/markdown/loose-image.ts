import { $remark } from "@milkdown/kit/utils";
import { remarkLooseImage } from "@/core/loose-image";

export const looseImagePlugin = $remark(
  "yworldLooseImage",
  () => remarkLooseImage,
);
