import { describe, expect, it } from "vitest";
import { isSongFamily, isYaHeiFamily } from "./docx-fonts";

describe("docx CJK font family matchers", () => {
  it("matches Word UI name 宋体（正文）", () => {
    expect(isSongFamily("宋体（正文）")).toBe(true);
    expect(isYaHeiFamily("宋体（正文）")).toBe(false);
  });

  it("matches 微软雅黑", () => {
    expect(isYaHeiFamily("微软雅黑")).toBe(true);
    expect(isSongFamily("微软雅黑")).toBe(false);
  });
});