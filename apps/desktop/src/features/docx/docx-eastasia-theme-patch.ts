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

/** Underlined runs of at least this many spaces are form blanks, not word spacing. */
const FILL_BLANK_MIN_SPACES = 8;

/**
 * SuperDoc 2.38 distributes `w:jc=both` slack across ordinary spaces, so a long
 * underlined `xml:space="preserve"` blank grows far past Word/WPS. NBSP is not a
 * justification opportunity in that engine path, so the underline stays near the
 * natural width of those spaces. Short underlined spaces (word gaps) are left alone.
 */
export function freezeUnderlinedFillBlanks(xml: string): string {
  return xml.replace(/<w:r\b[\s\S]*?<\/w:r>/g, (run) => {
    if (!/<w:u\b/.test(run)) {
      return run;
    }
    return run.replace(
      /<w:t(\s[^>]*)>([^<]*)<\/w:t>/g,
      (whole, attrs: string, text: string) => {
        const spaces = text.match(/ /g)?.length ?? 0;
        if (spaces < FILL_BLANK_MIN_SPACES) {
          return whole;
        }
        if (text.replace(/[ \u00A0]/g, "").length > 0) {
          return whole;
        }
        const next = text.replace(/ /g, "\u00A0");
        if (next === text) {
          return whole;
        }
        return `<w:t${attrs}>${next}</w:t>`;
      },
    );
  });
}

const SPACE_PADDED_TAIL_MAX = 16;
const SPACE_PADDED_LEAD_MIN = 20;

/**
 * WPS often right-aligns a short line (盖章 / 年 月 日) by prefixing dozens of
 * ordinary spaces under Normal `jc=both`. SuperDoc then wraps that padding onto
 * its own line and the label falls onto the next page.
 * Drop the leading spaces and set the paragraph to right alignment. Spaces
 * inside the label (年  月  日) stay.
 */
export function rightAlignSpacePaddedLines(xml: string): string {
  return xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (para) => {
    const joined = [...para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .map((match) => match[1])
      .join("");
    const padded = joined.match(/^( +)(\S[\s\S]*)$/);
    if (!padded || padded[1].length < SPACE_PADDED_LEAD_MIN) {
      return para;
    }
    const tail = padded[2].replace(/ +$/, "");
    if (tail.length === 0 || tail.length > SPACE_PADDED_TAIL_MAX) {
      return para;
    }

    let next = para;
    if (/<w:jc\b/.test(next)) {
      next = next.replace(/<w:jc\b([^>]*)\/>/, '<w:jc w:val="right"/>');
    } else if (/<w:pPr[\s>]/.test(next)) {
      next = next.replace(/<w:pPr([^>]*)>/, '<w:pPr$1><w:jc w:val="right"/>');
    } else {
      next = next.replace(
        /<w:p([^>]*)>/,
        '<w:p$1><w:pPr><w:jc w:val="right"/></w:pPr>',
      );
    }

    let remaining = padded[1].length;
    next = next.replace(
      /<w:t(\s[^>]*)>([^<]*)<\/w:t>/g,
      (whole, attrs: string, text: string) => {
        if (remaining <= 0) {
          return whole;
        }
        let index = 0;
        while (index < text.length && text[index] === " " && remaining > 0) {
          index += 1;
          remaining -= 1;
        }
        const rest = text.slice(index);
        if (!rest) {
          return "";
        }
        const spaceAttr = rest.startsWith(" ") || rest.endsWith(" ")
          ? attrs.includes("xml:space")
            ? attrs
            : `${attrs} xml:space="preserve"`
          : attrs;
        return `<w:t${spaceAttr}>${rest}</w:t>`;
      },
    );
    return next;
  });
}

/**
 * Empty paragraphs that copy a 16pt title style (no text, no drawing) still
 * consume a line. In this commitment letter they sit between the two letters
 * and push 「年 月 日」 onto a third page. Body blank lines stay (sz 24).
 */
export function dropEmptyHeadingParagraphs(xml: string): string {
  return xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (para) => {
    if (/<w:t[\s>]/.test(para) || /<w:drawing[\s>]/.test(para) || /<w:pict[\s>]/.test(para)) {
      return para;
    }
    const size = para.match(/<w:sz\b[^>]*w:val="(\d+)"/);
    if (!size || Number(size[1]) < 32) {
      return para;
    }
    return "";
  });
}

/**
 * Enterprise paragraphs set `w:overflowPunct`, so Word/WPS hang a fullwidth
 * "。" in the right margin instead of giving it a line of its own. SuperDoc
 * wraps that mark, and the extra line pushes 「年 月 日」 onto the next page.
 * A negative right indent of about two ems gives that mark room. Right-aligned
 * lines (盖章 / 年 月 日) are left on the margin.
 */
const OVERFLOW_PUNCT_SLACK_TWIPS = 560;

export function extendOverflowPunctuationMargin(xml: string): string {
  return xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (para) => {
    if (/<w:jc\b[^>]*w:val="right"/.test(para)) {
      return para;
    }
    const hangsPunctuation =
      /<w:overflowPunct\b/.test(para) || /[。，]/.test(para);
    if (!hangsPunctuation) {
      return para;
    }
    if (/<w:ind\b[^>]*\bw:right="/.test(para)) {
      return para;
    }
    if (/<w:ind\b/.test(para)) {
      return para.replace(
        /<w:ind\b/,
        `<w:ind w:right="-${OVERFLOW_PUNCT_SLACK_TWIPS}"`,
      );
    }
    if (/<w:pPr[\s>]/.test(para)) {
      return para.replace(
        /<w:pPr([^>]*)>/,
        `<w:pPr$1><w:ind w:right="-${OVERFLOW_PUNCT_SLACK_TWIPS}"/>`,
      );
    }
    return para;
  });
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
      xml = rightAlignSpacePaddedLines(xml);
      xml = dropEmptyHeadingParagraphs(xml);
      xml = extendOverflowPunctuationMargin(xml);
    }
    if (name !== "word/styles.xml") {
      xml = freezeUnderlinedFillBlanks(xml);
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