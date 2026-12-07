import type { SuperDoc } from "superdoc";
import {
  isSongFamily,
  isYaHeiFamily,
  YWORLD_SONG_FAMILY,
  YWORLD_YAHEI_FAMILY,
} from "./docx-fonts";

function targetFamilyForLogical(logical: string): string | null {
  if (isSongFamily(logical) || logical === "zh-CN") {
    return YWORLD_SONG_FAMILY;
  }
  if (isYaHeiFamily(logical)) {
    return YWORLD_YAHEI_FAMILY;
  }
  return null;
}

/** Map document logical CJK families after fonts resolve; await preload before layout settles. */
export async function applyDocumentFontAliases(
  superdoc: SuperDoc,
): Promise<void> {
  const fontsApi = superdoc.fonts;
  if (!fontsApi?.map) {
    return;
  }

  const logicalNames = new Set<string>();
  for (const name of fontsApi.getDocumentFonts?.() ?? []) {
    if (name.length > 0) {
      logicalNames.add(name);
    }
  }
  for (const row of fontsApi.getReport?.() ?? []) {
    if (typeof row.logicalFamily === "string" && row.logicalFamily.length > 0) {
      logicalNames.add(row.logicalFamily);
    }
  }

  const mappings: Record<string, string> = {};
  const preload: string[] = [];
  for (const logical of logicalNames) {
    const target = targetFamilyForLogical(logical);
    if (target) {
      mappings[logical] = target;
      preload.push(logical);
    }
  }

  if (Object.keys(mappings).length > 0) {
    fontsApi.map(mappings);
  }

  if (preload.length > 0 && typeof fontsApi.preload === "function") {
    await fontsApi.preload(preload);
  }
}