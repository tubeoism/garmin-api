import { describe, expect, it } from "vitest";
import activities from "./fixtures/activities.json";
import bodyBattery from "./fixtures/body-battery.json";
import hrv from "./fixtures/hrv.json";
import sleep from "./fixtures/sleep.json";
import { listFrom, parseActivities, parseBodyBattery, parseHrv, parseSleep } from "../src/sync/parse";

describe("parsers", () => {
  it("reads activities and skips items without an id", () => {
    const rows = parseActivities(activities);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      activity_id: 21000000001,
      activity_type: "trail_running",
      distance_m: 21097.5,
      elevation_gain_m: 1150,
      avg_hr: 148,
    });
    expect(rows[1]?.moving_duration_s).toBeNull();
    expect(JSON.parse(rows[0]!.raw_json).activityName).toBe("Ba Vi Trail");
  });

  it("reads sleep, including the dailySleepDTO wrapper", () => {
    const rows = parseSleep(sleep);
    expect(rows.map((r) => r.calendar_date)).toEqual(["2026-12-18", "2026-12-19"]);
    expect(rows[0]).toMatchObject({ total_sleep_s: 24300, deep_sleep_s: 5400, sleep_score: 82 });
    expect(rows[0]?.sleep_start_gmt).toBe(new Date(1797627600000).toISOString());
    expect(rows[1]).toMatchObject({ total_sleep_s: 21600, sleep_score: null });
  });

  it("reads HRV summaries from the wrapping object", () => {
    const rows = parseHrv(hrv);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ calendar_date: "2026-12-19", last_night_avg_ms: 47, status: "UNBALANCED" });
  });

  it("reads Body Battery and falls back to the level series for highest/lowest", () => {
    const rows = parseBodyBattery(bodyBattery);
    expect(rows[0]).toMatchObject({ calendar_date: "2026-12-18", charged: 68, highest: 90, lowest: 18 });
    expect(rows[1]).toMatchObject({ highest: 81, lowest: 25 });
  });

  it("tolerates empty or odd bodies", () => {
    expect(parseActivities(null)).toEqual([]);
    expect(parseSleep({})).toEqual([]);
    expect(listFrom({ something: [1, 2] })).toEqual([1, 2]);
    expect(parseHrv([{ status: "no date" }])).toEqual([]);
  });
});
