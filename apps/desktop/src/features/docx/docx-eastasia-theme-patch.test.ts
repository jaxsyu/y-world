import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  patchDocxEastAsiaThemeFonts,
  patchHeadingStylesLeftAlign,
  normalizeCjkEnumeratorPunctuation,
  patchRFontsEastAsiaThemeSlots,
  resolveHansTypefaceFromTheme,
} from "./docx-eastasia-theme-patch";

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../fixtures",
);

const localTemplateDocx = path.join(fixturesDir, "自选项目模板-240603.docx");
const localInternshipDocx = path.join(
  fixturesDir,
  "暑期实习学生安全责任承诺书(外出实习）.docx",
);

describe("docx eastAsia theme patch", () => {
  it("resolves Hans face from Office theme", () => {
    const themeXml = `<a:minorFont><a:latin typeface="Calibri"/><a:font script="Hans" typeface="宋体"/></a:minorFont>`;
    expect(resolveHansTypefaceFromTheme(themeXml, "minor")).toBe("宋体");
  });

  it("rewrites WPS minorEastAsia on ascii/hAnsi slots", () => {
    const before =
      '<w:rFonts w:hint="eastAsia" w:asciiTheme="minorEastAsia" w:hAnsiTheme="minorEastAsia"/>';
    const after = patchRFontsEastAsiaThemeSlots(before, {
      major: "黑体",
      minor: "宋体",
    });
    expect(after).toContain('w:eastAsia="宋体"');
    expect(after).toContain('w:asciiTheme="minorHAnsi"');
    expect(after).toContain('w:hAnsiTheme="minorHAnsi"');
    expect(after).not.toContain("minorEastAsia");
  });

  it("normalizes 五. to fullwidth 五． like other headings", () => {
    const xml =
      '<w:p><w:r><w:t xml:space="preserve">五. 项目预期</w:t></w:r></w:p>';
    const out = normalizeCjkEnumeratorPunctuation(xml);
    expect(out).toContain("五．\u00a0项目预期");
    expect(out).not.toContain("五. ");
  });

  it.skipIf(!existsSync(localTemplateDocx))(
    "fixture 自选项目 removes paragraph-mark rPr on 五",
    () => {
    const file = localTemplateDocx;
    const docXml = strFromU8(
      unzipSync(patchDocxEastAsiaThemeFonts(new Uint8Array(readFileSync(file))))[
        "word/document.xml"
      ],
    );
    const para =
      docXml.match(
        /<w:p><w:pPr><w:pStyle w:val="2"\/><\/w:pPr>[\s\S]*?五．[\s\S]*?<\/w:p>/,
      )?.[0] ?? "";
    expect(para).not.toContain("<w:pPr><w:pStyle w:val=\"2\"/><w:rPr>");
    expect(para).not.toContain("<w:r></w:pPr>");
  },
  );

  it.skipIf(!existsSync(localTemplateDocx))(
    "fixture 自选项目 patches 五. enumerator",
    () => {
    const file = localTemplateDocx;
    const docXml = strFromU8(
      unzipSync(patchDocxEastAsiaThemeFonts(new Uint8Array(readFileSync(file))))[
        "word/document.xml"
      ],
    );
    expect(docXml).toContain("五．\u00a0项目预期");
    expect(docXml).not.toMatch(/<w:t[^>]*>五\. /);
  },
  );

  it.skipIf(!existsSync(localTemplateDocx))(
    "sets heading styles to left align (自选项目 五. gap)",
    () => {
    const stylesPath = localTemplateDocx;
    const bytes = readFileSync(stylesPath);
    const stylesXml = strFromU8(
      unzipSync(patchDocxEastAsiaThemeFonts(new Uint8Array(bytes)))[
        "word/styles.xml"
      ],
    );
    const h1 = stylesXml.match(
      /<w:style[^>]*w:styleId="2"[^>]*>[\s\S]*?<\/w:style>/,
    )?.[0];
    expect(h1).toContain('w:jc w:val="left"');
  },
  );

  it("patchHeadingStylesLeftAlign is idempotent", () => {
    const once = patchHeadingStylesLeftAlign(
      '<w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>',
    );
    expect(once).toContain('w:jc w:val="left"');
    expect(patchHeadingStylesLeftAlign(once)).toBe(once);
  });

  it.skipIf(!existsSync(localInternshipDocx))(
    "patches 暑期实习 fixture document.xml",
    () => {
    const file = localInternshipDocx;
    const bytes = readFileSync(file);
    const patched = patchDocxEastAsiaThemeFonts(new Uint8Array(bytes));
    const docXml = strFromU8(unzipSync(patched)["word/document.xml"]);
    expect(docXml).toContain('w:eastAsia="宋体"');
    expect(docXml).not.toContain("minorEastAsia");
    expect(patchDocxEastAsiaThemeFonts(patched)).toEqual(patched);
  },
  );
});