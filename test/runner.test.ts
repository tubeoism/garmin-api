import { describe, expect, it } from "vitest";
import type { SyncConfig } from "../src/config";
import type { Env } from "../src/env";
import { runSync } from "../src/sync/runner";
import activities from "./fixtures/activities.json";
import bodyBattery from "./fixtures/body-battery.json";
import hrv from "./fixtures/hrv.json";
import sleep from "./fixtures/sleep.json";
import { FakeR2, asD1, migratedDb, type FakeD1 } from "./helpers/d1";
import { TOKEN_ROUTE, fakeGarmin, jsonResponse, type Handler } from "./helpers/garmin";

const NOW = new Date("2026-12-20T03:00:00Z"); // 10:00 in Hanoi
const cfg: SyncConfig = {
  baseUrl: "https://personal.connectapi.garmin.com",
  timeZone: "Asia/Ho_Chi_Minh",
  backfillDays: 40,
  overlapDays: 3,
  maxRequestsPerRun: 40,
  maxFitPerRun: 5,
  maxDetailPerRun: 8,
  sleepDetailDays: 3,
  spo2Days: 2,
};

function dataRoutes(overrides: Partial<Record<"activities" | "sleep" | "hrv" | "bb" | "file", Handler>> = {}) {
  return [
    TOKEN_ROUTE,
    [/\/activitylist-service\//, overrides.activities ?? (() => jsonResponse(activities))],
    [/\/sleep-service\//, overrides.sleep ?? (() => jsonResponse(sleep))],
    [/\/hrv-service\//, overrides.hrv ?? (() => jsonResponse(hrv))],
    [/\/bodyBattery\//, overrides.bb ?? (() => jsonResponse(bodyBattery))],
    [/\/download-service\//, overrides.file ?? (() => new Response(new Uint8Array([80, 75, 3, 4])))],
  ] as Array<[RegExp, Handler]>;
}

function env(db: FakeD1, extra: Partial<Env> = {}): Env {
  return { DB: asD1(db), GARMIN_PERSONAL_API_KEY: "test-key", ...extra };
}

describe("runSync", () => {
  it("stores the extra endpoints as payloads, one item per day or id", async () => {
    const db = migratedDb();
    const g = fakeGarmin([
      [/\/usersummary-service\/v2\/dailysummaries/, () => jsonResponse([
        { calendarDate: "2026-12-19", totalSteps: 12000, restingHeartRate: 48 },
        { calendarDate: "2026-12-20", totalSteps: 3000, restingHeartRate: 50 },
      ])],
      [/\/weight-service\//, () => jsonResponse({ dateWeightList: [
        { samplePk: 11, date: 1797638400000, weight: 68200 },
        { samplePk: 12, date: 1797638400000, weight: 68000 },
      ], totalAverage: { weight: 68100 } })],
      [/\/wellnessactivity-service\//, () => jsonResponse({ odd: "shape without dates" })],
      [/\/fitnessage-service\//, () => jsonResponse({ chronologicalAge: 40, fitnessAge: 33.5 })],
      [/\/heartRateZones/, () => jsonResponse([{ sport: "DEFAULT", zone1Floor: 100 }])],
      [/\/userprofile-service\//, () => jsonResponse({ id: 1 })],
      [/\/spo2acclimation\/2026-12-20/, () => jsonResponse({ averageSpO2: 96 })],
      [/\/sleep-service\/sleep\/dailySleep$/, (c) => (c.query.get("date") === "2026-12-19" ? new Response("", { status: 404 }) : jsonResponse({ dailySleepDTO: { calendarDate: c.query.get("date") } }))],
      [/\/activity-service\/activity\/21000000001$/, () => jsonResponse({ activityId: 21000000001, summaryDTO: { trainingLoad: 180 } })],
      [/\/activity-service\/activity\/21000000002$/, () => new Response("", { status: 403 })],
      ...dataRoutes(),
    ]);
    const report = await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });
    expect(report.status).toBe("ok");

    const rows = (source: string) => db.rows<{ key: string; calendar_date: string | null }>(
      "SELECT key, calendar_date FROM payloads WHERE source = ?1 ORDER BY key", source);
    // The summary returns the same two days for each window; they are upserted, not duplicated.
    expect(rows("daily_summary")).toEqual([
      { key: "2026-12-19", calendar_date: "2026-12-19" },
      { key: "2026-12-20", calendar_date: "2026-12-20" },
    ]);
    expect(rows("weight").map((r) => r.key)).toEqual(["2026-12-19#11", "2026-12-19#12"]);
    // A shape with no dates is kept whole under its window.
    expect(rows("wellness_activity").map((r) => r.key)).toEqual(["2026-11-11..2026-12-11", "2026-12-12..2026-12-20"]);
    expect(rows("fitness_age")).toEqual([{ key: "2026-12-20", calendar_date: "2026-12-20" }]);
    expect(rows("heart_rate_zones")).toEqual([{ key: "latest", calendar_date: "2026-12-20" }]);
    // SpO2 for 19/12 was missing (404): counted as empty, not as an error.
    expect(rows("spo2").map((r) => r.key)).toEqual(["2026-12-20"]);
    expect(rows("sleep_detail").map((r) => r.key)).toEqual(["2026-12-18", "2026-12-20"]);
    expect(rows("activity_detail").map((r) => r.key)).toEqual(["21000000001", "21000000002"]);
    expect(report.details).toEqual({ stored: 2, pending: 0 });
    const refused = db.rows<{ raw_json: string }>("SELECT raw_json FROM payloads WHERE key = '21000000002'")[0];
    expect(JSON.parse(refused!.raw_json)).toEqual({ unavailable: 403 });

    // Snapshots and today-only streams are not fetched again the same day.
    const g2 = fakeGarmin(dataRoutes());
    await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g2.fetchImpl, config: cfg });
    expect(g2.calls.some((c) => /heartRateZones|userprofile|fitnessage|^\/activity-service/.test(c.path))).toBe(false);
  });

  it("backfills every stream in windows and records where it stopped", async () => {
    const db = migratedDb();
    const g = fakeGarmin(dataRoutes());
    const report = await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });

    expect(report.status).toBe("ok");
    expect(report.today).toBe("2026-12-20");
    // 40 days back from 2026-12-20 starts 2026-11-11: two windows of up to 31 days.
    const sleepCalls = g.calls.filter((c) => c.path.endsWith("dailySleepSummariesByDate"));
    expect(sleepCalls.map((c) => [c.query.get("startDate"), c.query.get("endDate")])).toEqual([
      ["2026-11-11", "2026-12-11"],
      ["2026-12-12", "2026-12-20"],
    ]);
    expect(g.calls.find((c) => c.path.includes("hrv-service"))?.path).toBe(
      "/hrv-service/hrv/daily/2026-11-11/2026-12-11",
    );
    const state = db.rows<{ stream: string; synced_through: string }>("SELECT stream, synced_through FROM sync_state ORDER BY stream");
    expect(state.map((r) => r.stream)).toEqual([
      "activities", "body_battery", "daily_summary", "fitness_age", "heart_rate_zones", "hrv", "sleep",
      "sleep_detail", "spo2", "user_profile", "weight", "wellness_activity",
    ]);
    expect(new Set(state.map((r) => r.synced_through))).toEqual(new Set(["2026-12-20"]));
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 2 });
    expect(db.rows("SELECT COUNT(*) AS n FROM sleep_daily")[0]).toEqual({ n: 2 });
    // No R2 bucket: files stay pending and nothing is downloaded.
    expect(report.fit).toMatchObject({ skippedNoBucket: true, stored: 0, pending: 2 });
    expect(g.calls.some((c) => c.path.includes("download-service"))).toBe(false);
    const run = db.rows<{ status: string; requests_made: number }>("SELECT status, requests_made FROM sync_runs")[0];
    expect(run).toMatchObject({ status: "ok", requests_made: report.requestsMade });
  });

  it("later runs only refetch the overlap days and upserts without duplicates", async () => {
    const db = migratedDb();
    await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: fakeGarmin(dataRoutes()).fetchImpl, config: cfg });
    const g = fakeGarmin(dataRoutes());
    const next = new Date("2026-12-21T03:00:00Z");
    const report = await runSync(env(db), { trigger: "cron", now: next, fetchImpl: g.fetchImpl, config: cfg });

    expect(report.status).toBe("ok");
    const sleepCall = g.calls.find((c) => c.path.includes("sleep-service"));
    expect([sleepCall?.query.get("startDate"), sleepCall?.query.get("endDate")]).toEqual(["2026-12-18", "2026-12-21"]);
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 2 });
  });

  it("pages through activities 100 at a time", async () => {
    const db = migratedDb();
    const page = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ activityId: 1000 + start + i, startTimeLocal: "2026-12-01 06:00:00" }));
    const g = fakeGarmin(
      dataRoutes({
        activities: (c) => {
          if (c.query.get("startDate") !== "2026-11-11") return jsonResponse([]);
          const start = Number(c.query.get("start"));
          return jsonResponse(start === 0 ? page(0, 100) : page(100, 7));
        },
      }),
    );
    await runSync(env(db), { trigger: "manual", now: NOW, fetchImpl: g.fetchImpl, config: cfg });
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 107 });
    const firstWindow = g.calls.filter((c) => c.path.includes("activitylist") && c.query.get("startDate") === "2026-11-11");
    expect(firstWindow.map((c) => c.query.get("start"))).toEqual(["0", "100"]);
  });

  it("stores original files in R2 when a bucket is bound, and keeps them on later runs", async () => {
    const db = migratedDb();
    const r2 = new FakeR2();
    const e = env(db, { FIT_BUCKET: r2 as unknown as R2Bucket });
    const report = await runSync(e, { trigger: "cron", now: NOW, fetchImpl: fakeGarmin(dataRoutes()).fetchImpl, config: cfg });

    expect(report.fit).toMatchObject({ stored: 2, pending: 0, skippedNoBucket: false });
    expect([...r2.objects.keys()].sort()).toEqual(["activities/21000000001.zip", "activities/21000000002.zip"]);
    // A later run updates the activity rows but must not reset the stored file.
    const g = fakeGarmin(dataRoutes());
    await runSync(e, { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });
    expect(db.rows("SELECT DISTINCT fit_status FROM activities")).toEqual([{ fit_status: "stored" }]);
    expect(g.calls.some((c) => c.path.includes("download-service"))).toBe(false);
  });

  it("marks a file failed when Garmin refuses it, and carries on", async () => {
    const db = migratedDb();
    const e = env(db, { FIT_BUCKET: new FakeR2() as unknown as R2Bucket });
    const g = fakeGarmin(
      dataRoutes({
        file: (c) => (c.path.endsWith("21000000001") ? new Response("gone", { status: 404 }) : new Response(new Uint8Array([1]))),
      }),
    );
    const report = await runSync(e, { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });
    expect(report.fit).toMatchObject({ stored: 1, failed: 1, pending: 0 });
    expect(report.status).toBe("ok");
  });

  it("stops the run on rate limiting and keeps earlier progress", async () => {
    const db = migratedDb();
    const g = fakeGarmin(dataRoutes({ hrv: () => new Response("", { status: 429, headers: { "Retry-After": "60" } }) }));
    const report = await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });

    expect(report.status).toBe("partial");
    expect(report.stoppedEarly).toMatch(/rate limited/);
    expect(g.calls.some((c) => c.path.includes("bodyBattery"))).toBe(false);
    const state = db.rows<{ stream: string }>("SELECT stream FROM sync_state ORDER BY stream").map((r) => r.stream);
    expect(state).toEqual(["activities", "sleep"]);
  });

  it("spreads a long backfill over several runs when the budget runs out", async () => {
    const db = migratedDb();
    const tight: SyncConfig = { ...cfg, backfillDays: 365, maxRequestsPerRun: 6 };
    const g = fakeGarmin(dataRoutes({ activities: () => jsonResponse([]) }));
    const report = await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: tight });

    expect(report.status).toBe("partial");
    expect(report.stoppedEarly).toBe("request budget used up");
    expect(report.requestsMade).toBe(6);
    const act = report.streams.find((s) => s.stream === "activities");
    expect(act?.caughtUp).toBe(false);
    expect(act?.syncedThrough).not.toBeNull();
    // Next run resumes after the saved point instead of starting over.
    const g2 = fakeGarmin(dataRoutes({ activities: () => jsonResponse([]) }));
    await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g2.fetchImpl, config: tight });
    const firstStart = g2.calls.find((c) => c.path.includes("activitylist"))?.query.get("startDate");
    expect(firstStart! > "2025-12-21").toBe(true);
  });

  it("records an error run when the key is missing", async () => {
    const db = migratedDb();
    const report = await runSync({ DB: asD1(db) }, { trigger: "cron", now: NOW, config: cfg });
    expect(report.status).toBe("error");
    expect(report.stoppedEarly).toMatch(/GARMIN_PERSONAL_API_KEY/);
    expect(db.rows("SELECT status FROM sync_runs")).toEqual([{ status: "error" }]);
  });

  it("stops at once when the token request is refused", async () => {
    const db = migratedDb();
    const g = fakeGarmin(dataRoutes());
    const report = await runSync(env(db, { GARMIN_PERSONAL_API_KEY: "wrong" }), {
      trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg,
    });
    expect(report.status).toBe("error");
    expect(report.stoppedEarly).toMatch(/token request refused/);
    expect(g.calls).toHaveLength(1);
  });
});
