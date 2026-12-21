import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { MAX_IMPORT_ITEMS } from "../src/http/import";
import { handleRequest } from "../src/http/routes";
import { asD1, migratedDb } from "./helpers/d1";

const ADMIN = "admin-secret";
const CLIENT = "client-secret";
const NOW = new Date("2026-12-21T02:00:00Z");

function setup(extra: Partial<Env> = {}) {
  const db = migratedDb();
  // One activity and one night already synced from the API.
  db.sqlite.exec(`
    INSERT INTO activities (activity_id, activity_name, start_time_local, distance_m, raw_json, fetched_at)
      VALUES (100, 'From API', '2026-12-01 06:00:00', 10000, '{"activityId":100,"from":"api"}', 'x');
    INSERT INTO sleep_daily (calendar_date, total_sleep_s, raw_json, fetched_at)
      VALUES ('2026-12-01', 25000, '{"from":"api"}', 'x');
    INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at)
      VALUES ('daily_summary', '2026-12-01', '2026-12-01', '{"from":"api"}', 'x');
  `);
  const env: Env = { DB: asD1(db), ADMIN_TOKEN: ADMIN, CLIENT_TOKEN: CLIENT, ...extra };
  return { db, env };
}

function post(body: unknown, token = CLIENT, contentType = "application/json") {
  return new Request("https://garmin-api.example.workers.dev/v1/import", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const exportActivity = (id: number, date: string) => ({
  raw: {
    activityId: id,
    activityName: "Morning Run",
    activityType: { typeKey: "running" },
    startTimeLocal: `${date} 05:30:00`,
    startTimeGMT: `${date} 22:30:00`,
    distance: 8000,
    duration: 2700,
    averageHR: 148,
    _source: "garmin-export",
  },
});

describe("POST /v1/import", () => {
  it("fills empty activities and days and never overwrites synced rows", async () => {
    const { db, env } = setup();
    const res = await handleRequest(
      post({
        batchId: "b1",
        activities: [exportActivity(100, "2026-12-01"), exportActivity(7, "2020-05-02")],
        sleep: [
          { raw: { calendarDate: "2026-12-01", sleepTimeSeconds: 1, _source: "garmin-export" } },
          { raw: { calendarDate: "2020-05-02", sleepTimeSeconds: 27000, deepSleepSeconds: 5000, sleepStartTimestampGMT: 1588449600000 } },
        ],
        hrv: [{ raw: { calendarDate: "2020-05-02", lastNightAvg: 52, weeklyAvg: 50, status: "BALANCED" } }],
        bodyBattery: [{ raw: { date: "2020-05-02", charged: 60, drained: 55, highest: 90, lowest: 20 } }],
        payloads: [
          { source: "daily_summary", key: "2026-12-01", calendarDate: "2026-12-01", raw: { from: "export" } },
          { source: "daily_summary", key: "2020-05-02", calendarDate: "2020-05-02", raw: { movement: { steps: { value: 9000 } } } },
        ],
      }),
      env,
      { now: NOW },
    );
    expect(res.status).toBe(200);
    const report = (await res.json()) as Record<string, { inserted: number; existing: number; rejected: number }>;
    expect(report["activities"]).toMatchObject({ inserted: 1, existing: 1, rejected: 0 });
    expect(report["sleep"]).toMatchObject({ inserted: 1, existing: 1 });
    expect(report["hrv"]).toMatchObject({ inserted: 1 });
    expect(report["bodyBattery"]).toMatchObject({ inserted: 1 });
    expect(report["payloads"]).toMatchObject({ inserted: 1, existing: 1 });

    // The API rows are untouched.
    expect(db.rows("SELECT raw_json, distance_m FROM activities WHERE activity_id = 100")[0]).toEqual({
      raw_json: '{"activityId":100,"from":"api"}',
      distance_m: 10000,
    });
    expect(db.rows("SELECT total_sleep_s FROM sleep_daily WHERE calendar_date = '2026-12-01'")[0]).toEqual({ total_sleep_s: 25000 });
    expect(db.rows("SELECT raw_json FROM payloads WHERE source = 'daily_summary' AND key = '2026-12-01'")[0]).toEqual({
      raw_json: '{"from":"api"}',
    });

    // The imported rows go through the same parsers as the sync.
    expect(db.rows("SELECT distance_m, duration_s, avg_hr, activity_type, fit_status FROM activities WHERE activity_id = 7")[0]).toEqual({
      distance_m: 8000,
      duration_s: 2700,
      avg_hr: 148,
      activity_type: "running",
      fit_status: "pending",
    });
    expect(db.rows("SELECT total_sleep_s, deep_sleep_s, sleep_start_gmt FROM sleep_daily WHERE calendar_date = '2020-05-02'")[0]).toEqual({
      total_sleep_s: 27000,
      deep_sleep_s: 5000,
      sleep_start_gmt: "2020-05-02T20:00:00.000Z",
    });
    expect(db.rows("SELECT last_night_avg_ms, status FROM hrv_daily")[0]).toEqual({ last_night_avg_ms: 52, status: "BALANCED" });
    expect(db.rows("SELECT highest, lowest FROM body_battery_daily")[0]).toEqual({ highest: 90, lowest: 20 });

    // An audit row records the request.
    const log = db.rows<{ key: string; raw_json: string }>("SELECT key, raw_json FROM payloads WHERE source = 'import_log'");
    expect(log).toHaveLength(1);
    expect(log[0]?.key).toBe("2026-12-21T02:00:00.000Z#b1");
    expect(JSON.parse(log[0]?.raw_json ?? "{}").activities.inserted).toBe(1);
  });

  it("is safe to send twice", async () => {
    const { db, env } = setup();
    const body = { activities: [exportActivity(7, "2020-05-02")] };
    await handleRequest(post(body), env, { now: NOW });
    const again = (await (await handleRequest(post(body), env, { now: NOW })).json()) as {
      activities: { inserted: number; existing: number };
    };
    expect(again.activities).toMatchObject({ inserted: 0, existing: 1 });
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 2 });
  });

  it("accepts the admin token as well as the client token, and nothing else", async () => {
    const { env } = setup();
    expect((await handleRequest(post({}, ADMIN), env, { now: NOW })).status).toBe(200);
    expect((await handleRequest(post({}, "nope"), env, { now: NOW })).status).toBe(401);
    const noClient = setup({ CLIENT_TOKEN: undefined }).env;
    expect((await handleRequest(post({}, CLIENT), noClient, { now: NOW })).status).toBe(401);
  });

  it("counts items it cannot use and refuses sources the API owns", async () => {
    const { env } = setup();
    const res = await handleRequest(
      post({
        activities: [{ raw: { activityName: "no id" } }],
        sleep: [{ raw: { sleepTimeSeconds: 100 } }],
        payloads: [
          { source: "user_profile", key: "latest", raw: {} },
          { source: "weight", key: "2020-01-01", calendarDate: "01/01/2020", raw: {} },
          { source: "weight", key: "2020-01-02", calendarDate: "2020-01-02", raw: { latestWeight: { weight: 70000 } } },
        ],
      }),
      env,
      { now: NOW },
    );
    const report = (await res.json()) as {
      activities: { rejected: number };
      sleep: { rejected: number };
      payloads: { inserted: number; rejected: number };
      problems: string[];
    };
    expect(report.activities.rejected).toBe(1);
    expect(report.sleep.rejected).toBe(1);
    expect(report.payloads).toMatchObject({ inserted: 1, rejected: 2 });
    expect(report.problems.length).toBeGreaterThanOrEqual(3);
  });

  it("validates the request", async () => {
    const { env } = setup();
    expect((await handleRequest(post("not json"), env, { now: NOW })).status).toBe(400);
    expect((await handleRequest(post({}, CLIENT, "text/plain"), env, { now: NOW })).status).toBe(415);
    expect((await handleRequest(post({ activities: {} }), env, { now: NOW })).status).toBe(400);
    expect((await handleRequest(post({ sleep: [{ raw: 5 }] }), env, { now: NOW })).status).toBe(400);
    const tooMany = { hrv: Array.from({ length: MAX_IMPORT_ITEMS + 1 }, () => ({ raw: { calendarDate: "2020-01-01" } })) };
    expect((await handleRequest(post(tooMany), env, { now: NOW })).status).toBe(413);
    const huge = { activities: [{ raw: { activityId: 1, pad: "x".repeat(2 * 1024 * 1024) } }] };
    expect((await handleRequest(post(huge), env, { now: NOW })).status).toBe(413);
    const getReq = new Request("https://x.dev/v1/import", { headers: { authorization: `Bearer ${CLIENT}` } });
    expect((await handleRequest(getReq, env, { now: NOW })).status).toBe(405);
  });
});

describe("GET /v1/coverage", () => {
  it("gives row counts and date spans per stream", async () => {
    const { env } = setup();
    const req = new Request("https://x.dev/v1/coverage", { headers: { authorization: `Bearer ${CLIENT}` } });
    const body = (await (await handleRequest(req, env)).json()) as { items: Record<string, { rows: number; first: string | null }> };
    expect(body.items["activities"]).toEqual({ rows: 1, first: "2026-12-01", last: "2026-12-01" });
    expect(body.items["hrv"]).toEqual({ rows: 0, first: null, last: null });
    expect(body.items["payloads:daily_summary"]?.rows).toBe(1);
  });
});

describe("overwrite mode", () => {
  it("replaces rows with the same key, keeps the activity file link, and leaves other rows alone", async () => {
    const { db, env } = setup();
    db.sqlite.exec(`UPDATE activities SET fit_status = 'stored', fit_r2_key = 'activities/100.zip' WHERE activity_id = 100`);
    const res = await handleRequest(
      post({
        mode: "overwrite",
        activities: [exportActivity(100, "2026-12-01"), exportActivity(7, "2020-05-02"), exportActivity(7, "2020-05-02")],
        sleep: [{ raw: { calendarDate: "2026-12-01", sleepTimeSeconds: 26000 } }],
        payloads: [{ source: "daily_summary", key: "2026-12-01", calendarDate: "2026-12-01", raw: { from: "export" } }],
      }),
      env,
      { now: NOW },
    );
    const report = (await res.json()) as Record<string, { inserted: number; replaced: number; existing: number }>;
    expect(report["mode"]).toBe("overwrite");
    expect(report["activities"]).toMatchObject({ inserted: 1, replaced: 1, existing: 1 });
    expect(report["sleep"]).toMatchObject({ inserted: 0, replaced: 1 });
    expect(report["payloads"]).toMatchObject({ replaced: 1 });
    expect(db.rows("SELECT distance_m, fit_status, fit_r2_key FROM activities WHERE activity_id = 100")[0]).toEqual({
      distance_m: 8000,
      fit_status: "stored",
      fit_r2_key: "activities/100.zip",
    });
    expect(db.rows("SELECT total_sleep_s FROM sleep_daily WHERE calendar_date = '2026-12-01'")[0]).toEqual({ total_sleep_s: 26000 });
    expect(db.rows("SELECT raw_json FROM payloads WHERE source = 'daily_summary'")[0]).toEqual({ raw_json: '{"from":"export"}' });
  });

  it("refuses an unknown mode", async () => {
    const { env } = setup();
    expect((await handleRequest(post({ mode: "replace" }), env, { now: NOW })).status).toBe(400);
  });
});

describe("POST /v1/import/purge", () => {
  const purgeReq = (body: unknown) =>
    new Request("https://x.dev/v1/import/purge", {
      method: "POST",
      headers: { authorization: `Bearer ${CLIENT}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("counts without deleting on a dry run", async () => {
    const { db, env } = setup();
    const res = await handleRequest(
      purgeReq({ dryRun: true, from: "2026-11-01", to: "2026-12-31", streams: ["activities", "sleep", "payloads:daily_summary"] }),
      env,
      { now: NOW },
    );
    expect(await res.json()).toEqual({
      dryRun: true,
      from: "2026-11-01",
      to: "2026-12-31",
      rows: { activities: 1, sleep: 1, "payloads:daily_summary": 1 },
    });
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 1 });
  });

  it("deletes only with the exact confirmation phrase, only in range, and logs it", async () => {
    const { db, env } = setup();
    db.sqlite.exec(`INSERT INTO sleep_daily (calendar_date, raw_json, fetched_at) VALUES ('2019-01-01', '{}', 'x')`);
    const body = { from: "2026-11-01", to: "2026-12-31", streams: ["sleep", "payloads:daily_summary"] };
    expect((await handleRequest(purgeReq(body), env, { now: NOW })).status).toBe(409);
    expect((await handleRequest(purgeReq({ ...body, confirm: "xoa 2026-11-01 2026-12-31" }), env, { now: NOW })).status).toBe(409);
    const res = await handleRequest(purgeReq({ ...body, confirm: "XOA 2026-11-01 2026-12-31" }), env, { now: NOW });
    expect(((await res.json()) as { rows: unknown }).rows).toEqual({ sleep: 1, "payloads:daily_summary": 1 });
    expect(db.rows("SELECT calendar_date FROM sleep_daily")).toEqual([{ calendar_date: "2019-01-01" }]);
    expect(db.rows("SELECT COUNT(*) AS n FROM activities")[0]).toEqual({ n: 1 });
    expect(db.rows("SELECT key FROM payloads WHERE source = 'import_log'")).toEqual([{ key: "2026-12-21T02:00:00.000Z#purge" }]);
  });

  it("rejects bad ranges and unknown streams", async () => {
    const { env } = setup();
    const bad = [
      { from: "2026-12-31", to: "2026-01-01", streams: ["sleep"], dryRun: true },
      { from: "2026-01-01", to: "2026-12-31", streams: [], dryRun: true },
      { from: "2026-01-01", to: "2026-12-31", streams: ["sync_runs"], dryRun: true },
      { from: "2026-01-01", to: "2026-12-31", streams: ["payloads:user_profile"], dryRun: true },
    ];
    for (const b of bad) expect((await handleRequest(purgeReq(b), env, { now: NOW })).status).toBe(400);
  });
});
