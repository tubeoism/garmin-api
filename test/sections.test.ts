import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { handleRequest } from "../src/http/routes";
import { activityItem, buildActivities, buildRecovery, nightFrom, rangeFor } from "../src/http/sections";
import { asD1, migratedDb } from "./helpers/d1";

const NOW = new Date("2026-12-20T03:00:00Z");
const TZ = "Asia/Ho_Chi_Minh";

// Shapes copied from real Personal API responses (values shortened).
const RUN = {
  activityId: 11, activityName: "Hanoi Running", startTimeLocal: "2026-12-19 16:36:16",
  activityType: { typeKey: "running" }, distance: 16153.8, duration: 5991.5, movingDuration: 5984.9,
  elevationGain: 2, averageSpeed: 2.696, averageHR: 138, maxHR: 146, steps: 18906, calories: 1022,
  vO2MaxValue: 50, aerobicTrainingEffect: 4.1, anaerobicTrainingEffect: 0, trainingEffectLabel: "AEROBIC_BASE",
  avgPower: 161, normPower: 166, avgGroundContactTime: 238.9, avgVerticalOscillation: 6.91, avgVerticalRatio: 4.44,
  avgStrideLength: 161.76, minTemperature: 18, maxTemperature: 25, differenceBodyBattery: -18,
  moderateIntensityMinutes: 94, vigorousIntensityMinutes: 3, avgGradeAdjustedSpeed: 2.675,
  fastestSplit_1000: 359.99, fastestSplit_5000: 1833.5, fastestSplit_10000: 3691.9,
  hrTimeInZone_1: 25, hrTimeInZone_2: 138, hrTimeInZone_3: 5810.8, hrTimeInZone_4: 3, hrTimeInZone_5: 0,
};
const ROPE = { activityId: 12, activityName: "Rope", startTimeLocal: "2026-12-18 19:00:00", activityType: { typeKey: "jump_rope" }, duration: 900, averageHR: 120, trainingEffectLabel: "TEMPO" };
const SLEEP = {
  calendarDate: "2026-12-15", sleepTimeSeconds: 19139, napTimeSeconds: 0, deepSleepSeconds: 2940, lightSleepSeconds: 13080,
  remSleepSeconds: 3120, awakeSleepSeconds: 0, sleepStartTimestampLocal: 1797297887000, sleepEndTimestampLocal: 1797317026000,
  averageRespirationValue: 15, lowestRespirationValue: 11, highestRespirationValue: 21, awakeCount: 0, avgSleepStress: 12,
  avgHeartRate: 55, sleepScores: { overall: { value: 75, qualifierKey: "FAIR" } }, sleepNeed: { actual: 470 },
};

function seeded() {
  const db = migratedDb();
  const ins = db.sqlite.prepare("INSERT INTO activities (activity_id, activity_type, start_time_local, raw_json, fetched_at) VALUES (?, ?, ?, ?, 'x')");
  ins.run(11, "running", RUN.startTimeLocal, JSON.stringify(RUN));
  ins.run(12, "jump_rope", ROPE.startTimeLocal, JSON.stringify(ROPE));
  ins.run(13, "running", "2025-01-01 06:00:00", JSON.stringify({ ...RUN, startTimeLocal: "2025-01-01 06:00:00", fastestSplit_5000: 1500 }));
  db.sqlite.prepare("INSERT INTO sleep_daily (calendar_date, raw_json, fetched_at) VALUES (?, ?, 'x')").run("2026-12-15", JSON.stringify(SLEEP));
  db.sqlite.prepare("INSERT INTO hrv_daily (calendar_date, last_night_avg_ms, weekly_avg_ms, status, raw_json, fetched_at) VALUES (?, ?, ?, ?, ?, 'x')")
    .run("2026-12-18", 60, 58, "BALANCED", JSON.stringify({ baseline: { balancedLow: 56, balancedUpper: 71 } }));
  db.sqlite.prepare("INSERT INTO body_battery_daily (calendar_date, charged, drained, highest, lowest, raw_json, fetched_at) VALUES ('2026-12-19', 60, 70, 90, 20, '{}', 'x')").run();
  return db;
}

describe("section builders", () => {
  it("reads one activity's numbers from the raw JSON", () => {
    const a = activityItem(11, RUN);
    expect(a).toMatchObject({
      date: "2026-12-19", type: "running", km: 16.15, paceSPerKm: 370, gapSPerKm: 374, cadence: 190, avgHr: 138,
      vo2max: 50, aerobicTE: 4.1, teLabel: "AEROBIC_BASE", gctMs: 239, strideCm: 162, bodyBattery: -18, intensityMin: 100,
      hrZonesS: [25, 138, 5811, 3, 0], efficiency: 1.17,
    });
    const r = activityItem(12, ROPE);
    expect(r).toMatchObject({ km: null, paceSPerKm: null, cadence: null, efficiency: null, hrZonesS: null, intensityMin: null });
  });

  it("builds the activities page for the range", async () => {
    const d = await buildActivities(asD1(seeded()), rangeFor(TZ, 30, NOW));
    expect(d.activities.map((a) => a.id)).toEqual([11, 12]);
    const week = d.weekly.find((w) => w.weekStart === "2026-12-14")!;
    expect(week).toMatchObject({ runKm: 16.2, otherKm: 0, sessions: 2, hrZonesS: [25, 138, 5811, 3, 0], intensityMin: 100 });
    expect(d.types.map((t) => t.type)).toEqual(["running", "jump_rope"]);
    expect(d.teLabels).toEqual([{ label: "AEROBIC_BASE", count: 1 }, { label: "TEMPO", count: 1 }]);
    // The faster 5 km from 2025 is outside the range.
    expect(d.best.map((b) => [b.meters, b.seconds])).toEqual([[1000, 360], [5000, 1834], [10000, 3692]]);
  });

  it("builds the recovery page", async () => {
    expect(nightFrom("2026-12-15", SLEEP)).toMatchObject({ totalS: 19139, score: 75, quality: "FAIR", bedtime: "01:24", wake: "06:43", respAvg: 15, hr: 55, needMin: 470 });
    const d = await buildRecovery(asD1(seeded()), rangeFor(TZ, 30, NOW));
    expect(d.nights).toHaveLength(1);
    expect(d.hrv[0]).toMatchObject({ lastNight: 60, balancedLow: 56, balancedHigh: 71 });
    expect(d.bodyBattery[0]).toEqual({ date: "2026-12-19", charged: 60, drained: 70, highest: 90, lowest: 20 });
  });

  it("serves sections behind the token and rejects unknown names", async () => {
    const env = (): Env => ({ DB: asD1(seeded()), ADMIN_TOKEN: "t0k" });
    const req = (p: string, auth = true) => new Request(`https://x.dev${p}`, { headers: auth ? { authorization: "Bearer t0k" } : {} });
    expect((await handleRequest(req("/v1/dashboard/activities", false), env())).status).toBe(401);
    const res = await handleRequest(req("/v1/dashboard/activities?days=30"), env(), { now: NOW });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { activities: unknown[]; lastSync: unknown };
    expect(body.activities).toHaveLength(2);
    expect(body.lastSync).toBeNull();
    expect((await handleRequest(req("/v1/dashboard/nope"), env())).status).toBe(404);
    expect((await handleRequest(req("/v1/dashboard/constructor"), env())).status).toBe(404);
    expect((await handleRequest(req("/v1/dashboard/recovery?days=2"), env())).status).toBe(400);
  });
});
