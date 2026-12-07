import { describe, expect, it } from "vitest";
import { recentGroup } from "./recent-groups";

function noon(year: number, month: number, day: number): number {
  return Math.floor(new Date(year, month, day, 12).getTime() / 1000);
}

describe("recent groups", () => {
  const now = new Date(2026, 0, 7, 15);

  it("uses Monday as the week start for Chinese", () => {
    expect(now.getDay()).toBe(3);
    expect(recentGroup(noon(2026, 0, 7), now, 1)).toBe("today");
    expect(recentGroup(noon(2026, 0, 5), now, 1)).toBe("week");
    expect(recentGroup(noon(2026, 0, 4), now, 1)).toBe("earlier");
  });

  it("uses Sunday as the week start for English", () => {
    expect(recentGroup(noon(2026, 0, 4), now, 0)).toBe("week");
    expect(recentGroup(noon(2026, 0, 3), now, 0)).toBe("earlier");
  });
});