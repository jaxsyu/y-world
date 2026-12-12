import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  joinFrontMatter,
  splitFrontMatter,
} from "@/core/markdown-front-matter";
import { roundTripMarkdown } from "./markdown-fidelity";

const FIXTURE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../tests/fixtures/markdown",
);

function markdownFixtures(dir = FIXTURE_ROOT): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...markdownFixtures(full));
    } else if (entry.endsWith(".md")) {
      found.push(full);
    }
  }
  return found.sort();
}

const samplesReady = existsSync(FIXTURE_ROOT);

describe.skipIf(!samplesReady)("markdown source fidelity", () => {
  const files = markdownFixtures();

  it("covers the compatibility sample library", () => {
    const names = files.map((file) => path.relative(FIXTURE_ROOT, file));
    expect(names).toEqual(
      expect.arrayContaining([
        "basic.md",
        "images/images.md",
        "nested/parent.md",
        "structure.md",
        "code.md",
        "extensions.md",
        "special/edge.md",
        "special/empty.md",
        "front-matter.md",
      ]),
    );
  });

  it.each(files.map((file) => [path.relative(FIXTURE_ROOT, file), file]))(
    "keeps %s unchanged when it is parsed and serialized",
    async (_name, file) => {
      const raw = readFileSync(file, "utf8");
      const split = splitFrontMatter(raw);
      const body = await roundTripMarkdown(split.body);
      expect(body).toBe(split.body);
      expect(joinFrontMatter(split.frontMatter, body)).toBe(raw);
    },
  );

  it("keeps image references and unsupported syntax in the serialized text", async () => {
    const images = readFileSync(
      path.join(FIXTURE_ROOT, "images/images.md"),
      "utf8",
    );
    const edge = readFileSync(
      path.join(FIXTURE_ROOT, "special/edge.md"),
      "utf8",
    );
    expect(await roundTripMarkdown(images)).toContain("../图片/我的 图片.png");
    expect(await roundTripMarkdown(images)).toContain("data:image/png;base64,");
    const kept = await roundTripMarkdown(edge);
    expect(kept).toContain("::: spoiler");
    expect(kept).toContain("不要丢掉这段");
  });
});

const HTML_MERMAID_FIXTURE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../fixtures/markdown-html-mermaid.md",
);

describe("committed html and mermaid fixture", () => {
  it("keeps the html and mermaid source unchanged", async () => {
    const raw = readFileSync(HTML_MERMAID_FIXTURE, "utf8");
    const split = splitFrontMatter(raw);
    const body = await roundTripMarkdown(split.body);
    expect(body).toBe(split.body);
    expect(joinFrontMatter(split.frontMatter, body)).toBe(raw);
    expect(body).toContain("<span");
    expect(body).toContain("<video");
    expect(body).toContain("<audio");
    expect(body).toContain("<table>");
    expect(body).toContain('[yworld-home]: https://example.com "Yworld test link"');
    expect(body).toContain("[^note]: 这是脚注内容。");
    expect(body).toContain("```mermaid");
    expect(body).toContain("flowchart TD");
  });
});
