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
  it("backfills every stream in windows and records where it stopped", async () => {
    const db = migratedDb();
    const g = fakeGarmin(dataRoutes());
    const report = await runSync(env(db), { trigger: "cron", now: NOW, fetchImpl: g.fetchImpl, config: cfg });

    expect(report.status).toBe("ok");
    expect(report.today).toBe("2026-12-20");
    // 40 days back from 2026-12-20 starts 2026-11-11: two windows of up to 31 days.
    const sleepCalls = g.calls.filter((c) => c.path.includes("sleep-service"));
    expect(sleepCalls.map((c) => [c.query.get("startDate"), c.query.get("endDate")])).toEqual([
      ["2026-11-11", "2026-12-11"],
      ["2026-12-12", "2026-12-20"],
    ]);
    expect(g.calls.find((c) => c.path.includes("hrv-service"))?.path).toBe(
      "/hrv-service/hrv/daily/2026-11-11/2026-12-11",
    );
    expect(db.rows("SELECT stream, synced_through FROM sync_state ORDER BY stream")).toEqual([
      { stream: "activities", synced_through: "2026-12-20" },
      { stream: "body_battery", synced_through: "2026-12-20" },
      { stream: "hrv", synced_through: "2026-12-20" },
      { stream: "sleep", synced_through: "2026-12-20" },
    ]);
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
