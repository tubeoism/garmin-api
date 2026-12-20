import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { handleRequest } from "../src/http/routes";
import { activityItem, buildActivities, buildBody, buildDaily, buildRecovery, dayFrom, nightFrom, overviewExtra, rangeFor } from "../src/http/sections";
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

  it("builds the daily page from the daily summary and SpO2 payloads", async () => {
    const DAY = {
      calendarDate: "2026-12-18", movement: { steps: { goal: 10000, value: 14126, distanceInMeters: 11800 }, floorsAscended: { value: 7 } },
      calories: { burnedResting: 1822, burnedActive: 900, burnedTotal: 2722 }, heartRate: { minValue: 50, maxValue: 170, restingValue: 52 },
      intensityMinutes: { goal: 500, moderate: 30, vigorous: 20 },
      stress: { avgLevel: 31, maxLevel: 90, totalDurationInMillis: 86000000, restDurationInMillis: 3600000, lowStressDurationInMillis: 1800000, mediumStressDurationInMillis: 600000, highStressDurationInMillis: 0 },
      respiration: { avgValue: 17, minValue: 10, maxValue: 30 }, bodyBattery: { minValue: 5, maxValue: 80 }, hydration: { goalInFractionalMl: 2500, consumedInFractionalMl: 0 },
    };
    expect(dayFrom("2026-12-16", { stress: { avgLevel: -1, totalDurationInMillis: 0 } }, null)).toMatchObject({ stressAvg: null, stressMin: null, steps: null });
    const db = seeded();
    const ins = db.sqlite.prepare("INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES (?, ?, ?, ?, 'x')");
    ins.run("daily_summary", "2026-12-18", "2026-12-18", JSON.stringify(DAY));
    ins.run("daily_summary", "2026-12-14..2026-12-15", "2026-12-14", JSON.stringify({ whole: true })); // a window that could not be split is skipped
    ins.run("spo2", "2026-12-18", "2026-12-18", JSON.stringify({ averageSpO2: 96, lowestSpO2: 89, avgSleepSpO2: 95 }));
    ins.run("weight", "2026-12-09", "2026-12-09", JSON.stringify({ latestWeight: { weight: 65800 }, allWeightMetrics: [{ calendarDate: "2026-12-09", weight: 65800, bmi: 24.17, bodyFat: null }] }));
    const d = await buildDaily(asD1(db), rangeFor(TZ, 30, NOW));
    expect(d.days).toHaveLength(1);
    expect(d.days[0]).toMatchObject({ steps: 14126, distanceKm: 11.8, restingHr: 52, stressAvg: 31, stressMin: [60, 30, 10, 0], spo2Avg: 96, spo2Sleep: 95 });
    expect(d.weeklyIntensity.find((w) => w.weekStart === "2026-12-14")).toEqual({ weekStart: "2026-12-14", moderate: 30, vigorous: 20, total: 70 });
    expect(d.intensityGoal).toBe(500);
    const ex = await overviewExtra(asD1(db), rangeFor(TZ, 30, NOW));
    expect(ex).toMatchObject({ vo2max: { date: "2026-12-19", value: 50 }, steps7d: 14126, restingHr: { date: "2026-12-18", value: 52 }, weight: { date: "2026-12-09", kg: 65.8 } });
  });

  it("builds the body page, including zone lists", async () => {
    const db = seeded();
    const ins = db.sqlite.prepare("INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES (?, ?, ?, ?, 'x')");
    ins.run("weight", "2026-12-09", "2026-12-09", JSON.stringify({ allWeightMetrics: [{ calendarDate: "2026-12-09", weight: 65800, bmi: 24.17 }] }));
    ins.run("fitness_age", "2026-12-20", "2026-12-20", JSON.stringify({ chronologicalAge: 40, fitnessAge: 36.82, achievableFitnessAge: 34.5, components: { rhr: { value: 52 }, bmi: { value: 24.2, targetValue: 21.3, potentialAge: 36.98 } } }));
    ins.run("heart_rate_zones", "latest", "2026-12-20", JSON.stringify([{ sport: "RUNNING", trainingMethod: "HR_MAX", maxHeartRateUsed: 183, restingHeartRateUsed: 50, lactateThresholdHeartRateUsed: 167, zone1Floor: 92, zone2Floor: 110, zone3Floor: 128, zone4Floor: 146, zone5Floor: 165 }]));
    const d = await buildBody(asD1(db), rangeFor(TZ, 30, NOW));
    expect(d.weights).toEqual([{ date: "2026-12-09", kg: 65.8, bmi: 24.2, bodyFatPct: null, muscleKg: null, bodyWaterPct: null, boneKg: null, visceralFat: null }]);
    expect(d.fitnessAge).toEqual([{ date: "2026-12-20", fitnessAge: 36.8, chronologicalAge: 40, achievable: 34.5 }]);
    expect(d.fitnessComponents).toContainEqual({ key: "bmi", value: 24.2, target: 21.3, potentialAge: 37 });
    expect(d.vo2max).toEqual([{ date: "2026-12-19", value: 50 }]);
    expect(d.zones).toEqual([{ sport: "RUNNING", method: "HR_MAX", maxHr: 183, restingHr: 50, lthr: 167, floors: [92, 110, 128, 146, 165] }]);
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
