import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures",
);

const fixtures = [
  "自选项目模板-240603.docx",
  "暑期实习学生安全责任承诺书(外出实习）.docx",
] as const;

for (const fixture of fixtures) {
  const localPath = path.join(fixturesDir, fixture);
  test(`font report: ${fixture}`, async ({ page }) => {
    test.skip(
      !existsSync(localPath),
      "local Chinese acceptance DOCX not in fixtures/",
    );
    await page.goto(`/?fixture=${encodeURIComponent(fixture)}`, {
      waitUntil: "networkidle",
    });
    await page.waitForFunction(
      () =>
        window.__docxHarness?.ready &&
        window.__docxHarness?.fontsSettled &&
        (window.__docxHarness?.report?.length ?? 0) > 0,
      { timeout: 90_000 },
    );
    const harness = await page.evaluate(() => window.__docxHarness);
    expect(harness?.missing).toEqual([]);
    const unresolved = (harness?.report ?? []).filter((row) => {
      if (!row || typeof row !== "object") {
        return false;
      }
      const r = row as Record<string, unknown>;
      const logical = String(r.logicalFamily ?? r.requestedFamily ?? "");
      const physical = String(r.physicalFamily ?? r.renderFamily ?? "");
      const isCjk =
        /宋|雅黑|仿宋|黑体|等线|微软|YaHei|SimSun|汉仪|苹方|PingFang|zh-CN/i.test(
          logical,
        );
      return isCjk && !physical.includes("Yworld DOCX");
    });
    expect(
      unresolved,
      `CJK fonts should map to Yworld faces: ${JSON.stringify(unresolved)}`,
    ).toEqual([]);
  });
}