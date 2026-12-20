import { describe, expect, it } from "vitest";
import { addDays, dateWindows, isIsoDate, todayIn } from "../src/dates";

describe("dates", () => {
  it("gives today's date in the configured time zone", () => {
    // 2026-12-19 18:30 UTC is already 2026-12-20 in Hanoi (UTC+7).
    const now = new Date("2026-12-19T18:30:00Z");
    expect(todayIn("Asia/Ho_Chi_Minh", now)).toBe("2026-12-20");
    expect(todayIn("UTC", now)).toBe("2026-12-19");
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });

  it("splits a range into windows no longer than the cap", () => {
    expect(dateWindows("2026-01-01", "2026-02-15", 31)).toEqual([
      { from: "2026-01-01", to: "2026-01-31" },
      { from: "2026-02-01", to: "2026-02-15" },
    ]);
    expect(dateWindows("2026-01-05", "2026-01-05", 31)).toEqual([{ from: "2026-01-05", to: "2026-01-05" }]);
    expect(dateWindows("2026-01-06", "2026-01-05", 31)).toEqual([]);
  });

  it("validates calendar dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-3")).toBe(false);
    expect(isIsoDate("2026-02-03; DROP TABLE x")).toBe(false);
  });
});
