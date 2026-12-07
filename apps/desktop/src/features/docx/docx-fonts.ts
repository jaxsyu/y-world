import { superdocFonts } from "@superdoc/fonts";
import notoSansSc400 from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-400-normal.woff2?url";
import notoSansSc700 from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-700-normal.woff2?url";
import notoSerifSc400 from "@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-400-normal.woff2?url";
import notoSerifSc700 from "@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-700-normal.woff2?url";
import type { Config } from "superdoc";

/** Registered physical family: metric source for 宋体 / SimSun (serif). */
export const YWORLD_SONG_FAMILY = "Yworld DOCX Song";

/** Registered physical family: metric source for 微软雅黑 (sans). */
export const YWORLD_YAHEI_FAMILY = "Yworld DOCX YaHei";

export function isSongFamily(logicalFamily: string): boolean {
  const compact = logicalFamily.replace(/\s/g, "");
  return (
    /宋体|新宋体|华文中宋|华文宋体|SimSun|NSimSun|STSong|Songti/i.test(compact) ||
    compact.includes("宋体")
  );
}

export function isYaHeiFamily(logicalFamily: string): boolean {
  const compact = logicalFamily.replace(/\s/g, "");
  return (
    /微软雅黑|MicrosoftYaHei|YaHei|雅黑/i.test(compact) ||
    compact.includes("雅黑")
  );
}

const CJK_FONT_MAP: Record<string, string> = {
  宋体: YWORLD_SONG_FAMILY,
  "宋体（正文）": YWORLD_SONG_FAMILY,
  "宋体(正文)": YWORLD_SONG_FAMILY,
  "宋体 (正文)": YWORLD_SONG_FAMILY,
  新宋体: YWORLD_SONG_FAMILY,
  华文中宋: YWORLD_SONG_FAMILY,
  华文宋体: YWORLD_SONG_FAMILY,
  SimSun: YWORLD_SONG_FAMILY,
  NSimSun: YWORLD_SONG_FAMILY,
  微软雅黑: YWORLD_YAHEI_FAMILY,
  "微软雅黑 Light": YWORLD_YAHEI_FAMILY,
  "Microsoft YaHei": YWORLD_YAHEI_FAMILY,
  "Microsoft YaHei UI": YWORLD_YAHEI_FAMILY,
  仿宋: YWORLD_SONG_FAMILY,
  "仿宋_GB2312": YWORLD_SONG_FAMILY,
  华文仿宋: YWORLD_SONG_FAMILY,
  黑体: YWORLD_YAHEI_FAMILY,
  华文黑体: YWORLD_YAHEI_FAMILY,
  等线: YWORLD_YAHEI_FAMILY,
  DengXian: YWORLD_YAHEI_FAMILY,
  楷体: YWORLD_SONG_FAMILY,
  "楷体_GB2312": YWORLD_SONG_FAMILY,
  华文楷体: YWORLD_SONG_FAMILY,
  华文细黑: YWORLD_YAHEI_FAMILY,
  MicrosoftYaHei: YWORLD_YAHEI_FAMILY,
  "苹方-简": YWORLD_YAHEI_FAMILY,
  "PingFang SC": YWORLD_YAHEI_FAMILY,
  "Songti SC": YWORLD_SONG_FAMILY,
  "STSongti-SC-Regular": YWORLD_SONG_FAMILY,
  汉仪书宋二KW: YWORLD_SONG_FAMILY,
  汉仪中黑KW: YWORLD_YAHEI_FAMILY,
  "zh-CN": YWORLD_SONG_FAMILY,
};

const CJK_FAMILIES: NonNullable<Config["fonts"]>["families"] = [
  {
    family: YWORLD_SONG_FAMILY,
    faces: [
      {
        source: notoSerifSc400,
        weight: 400,
        style: "normal",
      },
      {
        source: notoSerifSc700,
        weight: 700,
        style: "normal",
      },
    ],
  },
  {
    family: YWORLD_YAHEI_FAMILY,
    faces: [
      {
        source: notoSansSc400,
        weight: 400,
        style: "normal",
      },
      {
        source: notoSansSc700,
        weight: 700,
        style: "normal",
      },
    ],
  },
];

/** Office substitutes + hosted CJK faces for layout/measurement fidelity. */
export const yworldDocxFonts = {
  ...superdocFonts,
  families: CJK_FAMILIES,
  map: { ...CJK_FONT_MAP },
} satisfies NonNullable<Config["fonts"]>;