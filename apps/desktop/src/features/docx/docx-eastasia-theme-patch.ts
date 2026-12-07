import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const EAST_ASIA_THEME = /(?:major|minor)EastAsia/;

/** Hans script East Asian typeface from theme major/minor font scheme. */
export function resolveHansTypefaceFromTheme(
  themeXml: string,
  kind: "major" | "minor",
): string {
  const blockRe =
    kind === "major"
      ? /<a:majorFont>[\s\S]*?<\/a:majorFont>/
      : /<a:minorFont>[\s\S]*?<\/a:minorFont>/;
  const block = themeXml.match(blockRe)?.[0] ?? "";
  const hans = block.match(/script="Hans"\s+typeface="([^"]+)"/);
  if (hans?.[1]) {
    return hans[1];
  }
  const latin = block.match(/<a:latin\s+typeface="([^"]+)"/);
  return latin?.[1] ?? "宋体";
}

function hAnsiSlotForEastAsiaSlot(slot: string): string | null {
  if (slot === "minorEastAsia") {
    return "minorHAnsi";
  }
  if (slot === "majorEastAsia") {
    return "majorHAnsi";
  }
  return null;
}

function resolveEastAsiaTypeface(
  slot: string,
  hans: { major: string; minor: string },
): string {
  return slot === "majorEastAsia" ? hans.major : hans.minor;
}

/**
 * WPS/Word sometimes put `minorEastAsia` on ascii/hAnsi theme slots. SuperDoc currently
 * measures those runs as Calibri/Carlito. Expand to explicit eastAsia + latin theme slots.
 */
export function patchRFontsEastAsiaThemeSlots(
  xml: string,
  hans: { major: string; minor: string },
): string {
  return xml.replace(/<w:rFonts\b[^/]*\/>/g, (tag) => {
    if (!EAST_ASIA_THEME.test(tag)) {
      return tag;
    }

    let out = tag;
    let eastAsia = out.match(/\bw:eastAsia="([^"]+)"/)?.[1];

    const themeAttrs = [
      "asciiTheme",
      "hAnsiTheme",
      "eastAsiaTheme",
      "cstheme",
    ] as const;

    for (const attr of themeAttrs) {
      const m = out.match(new RegExp(`\\bw:${attr}="((?:major|minor)EastAsia)"`));
      if (!m) {
        continue;
      }
      const slot = m[1];
      const latinSlot = hAnsiSlotForEastAsiaSlot(slot);
      if (!latinSlot) {
        continue;
      }
      eastAsia ??= resolveEastAsiaTypeface(slot, hans);
      if (attr === "asciiTheme" || attr === "hAnsiTheme") {
        out = out.replace(m[0], `w:${attr}="${latinSlot}"`);
      }
    }

    if (eastAsia && !/\bw:eastAsia="/.test(out)) {
      out = out.replace("<w:rFonts", `<w:rFonts w:eastAsia="${eastAsia}"`);
    }

    if (/\bw:eastAsia="/.test(out)) {
      out = out.replace(/\s*w:eastAsiaTheme="(?:major|minor)EastAsia"/g, "");
    }

    return out;
  });
}

function isHeadingParagraphStyle(body: string): boolean {
  if (/w:name w:val="heading /i.test(body)) {
    return true;
  }
  return (
    /<w:outlineLvl w:val="/.test(body) &&
    !/w:name w:val="Normal"/.test(body) &&
    !/w:default="1"/.test(body)
  );
}

/**
 * Heading styles inherit Normal's `w:jc both` via basedOn; SuperDoc then distributes
 * characters (e.g. splits "五" onto its own line with huge letter-spacing). Word/WPS
 * keep headings visually left-aligned.
 */
export function patchHeadingStylesLeftAlign(stylesXml: string): string {
  return stylesXml.replace(
    /<w:style(\s[^>]*w:type="paragraph"[^>]*)>([\s\S]*?)<\/w:style>/g,
    (whole, _openAttrs, body) => {
      if (!isHeadingParagraphStyle(body)) {
        return whole;
      }
      if (!/<w:pPr[\s>]/.test(body)) {
        return whole;
      }
      if (/<w:jc w:val="left"/.test(body)) {
        return whole;
      }
      if (/<w:jc w:val=/.test(body)) {
        return whole.replace(/<w:jc w:val="[^"]*"/, '<w:jc w:val="left"');
      }
      return whole.replace(/<w:pPr>/, '<w:pPr><w:jc w:val="left"/>');
    },
  );
}

const CJK_ENUM_ASCII_PERIOD =
  /^([一二三四五六七八九十百千万亿\d]+)\.(\s*)/;

/**
 * SuperDoc line-breaks after an ASCII `.` when `w:lang="en-US"` (e.g. `五. 项目…`).
 * Other headings in the same doc use the full-width `．` (U+FF0E) like WPS.
 */
function normalizeEnumeratorText(text: string): string {
  let next = text.replace(CJK_ENUM_ASCII_PERIOD, (_, num, sp) => `${num}．${sp}`);
  // Keep section number glued to the title line (SuperDoc breaks too eagerly after `五． `).
  next = next.replace(
    /^([一二三四五六七八九十百千万亿\d]+．)([ \u00A0])/,
    (_, num) => `${num}\u00A0`,
  );
  return next;
}

export function normalizeCjkEnumeratorPunctuation(xml: string): string {
  return xml.replace(
    /<w:t(\s[^>]*)>([^<]*)<\/w:t>/g,
    (whole, attrs, text) => {
      const next = normalizeEnumeratorText(text);
      if (next === text) {
        return whole;
      }
      return `<w:t${attrs}>${next}</w:t>`;
    },
  );
}

/** Prefer zh-CN on Chinese section headings so `.` is not an EN line-break boundary. */
export function normalizeCjkSectionParagraphLang(xml: string): string {
  return xml.replace(/<w:p[\s\S]*?<\/w:p>/g, (para) => {
    if (!/<w:t[^>]*>[一二三四五六七八九十\d]+[.．]/.test(para)) {
      return para;
    }
    if (!/w:val="en-US"/.test(para)) {
      return para;
    }
    return para.replace(/w:val="en-US"/g, 'w:val="zh-CN"');
  });
}

/**
 * Paragraph-mark `w:rPr` inside `w:pPr` (only on some WPS headings) can make SuperDoc
 * break after the section number instead of flowing like WPS/Word.
 */
export function stripParagraphMarkRPr(xml: string): string {
  return xml.replace(
    /<w:pPr>([\s\S]*?)<\/w:pPr>/g,
    (whole, inner) => {
      if (!inner.includes("<w:rPr>")) {
        return whole;
      }
      const cleaned = inner.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/g, "");
      return `<w:pPr>${cleaned}</w:pPr>`;
    },
  );
}

export function patchCjkSectionLayoutXml(xml: string): string {
  let out = stripParagraphMarkRPr(xml);
  out = normalizeCjkEnumeratorPunctuation(out);
  out = normalizeCjkSectionParagraphLang(out);
  return out;
}

const WORD_XML_PART =
  /^word\/(?:document|styles|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/**
 * Patch DOCX parts so eastAsia theme slots resolve to real CJK family names.
 * Idempotent for already-patched parts.
 */
export function patchDocxEastAsiaThemeFonts(docxBytes: Uint8Array): Uint8Array {
  const files = unzipSync(docxBytes);
  const themePart = files["word/theme/theme1.xml"];
  if (!themePart) {
    return docxBytes;
  }
  const themeXml = strFromU8(themePart);
  const hans = {
    major: resolveHansTypefaceFromTheme(themeXml, "major"),
    minor: resolveHansTypefaceFromTheme(themeXml, "minor"),
  };

  let changed = false;
  for (const name of Object.keys(files)) {
    if (!WORD_XML_PART.test(name)) {
      continue;
    }
    const original = strFromU8(files[name]);
    let xml = original;
    if (name === "word/styles.xml") {
      xml = patchHeadingStylesLeftAlign(xml);
    }
    if (name === "word/document.xml") {
      xml = patchCjkSectionLayoutXml(xml);
    }
    const patched = patchRFontsEastAsiaThemeSlots(xml, hans);
    if (patched !== original) {
      files[name] = strToU8(patched);
      changed = true;
    }
  }

  if (!changed) {
    return docxBytes;
  }
  return zipSync(files, { level: 6 });
}