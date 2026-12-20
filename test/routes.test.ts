import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { handleRequest } from "../src/http/routes";
import { FakeR2, asD1, migratedDb } from "./helpers/d1";
import { TOKEN_ROUTE, fakeGarmin, jsonResponse } from "./helpers/garmin";

const TOKEN = "admin-secret";

function setup(extra: Partial<Env> = {}) {
  const db = migratedDb();
  db.sqlite.exec(`
    INSERT INTO activities (activity_id, activity_name, start_time_local, raw_json, fetched_at, fit_status, fit_r2_key)
      VALUES (1, 'A', '2026-12-01 06:00:00', '{"activityId":1}', 'x', 'stored', 'activities/1.zip'),
             (2, 'B', '2026-12-10 06:00:00', '{"activityId":2}', 'x', 'pending', NULL);
    INSERT INTO hrv_daily (calendar_date, last_night_avg_ms, raw_json, fetched_at)
      VALUES ('2026-12-01', 50, '{}', 'x'), ('2026-12-02', 55, '{}', 'x');
  `);
  const env: Env = { DB: asD1(db), ADMIN_TOKEN: TOKEN, ...extra };
  return { db, env };
}

const get = (path: string, auth = true) =>
  new Request(`https://garmin-api.example.workers.dev${path}`, {
    headers: auth ? { authorization: `Bearer ${TOKEN}` } : {},
  });

describe("HTTP routes", () => {
  it("serves /health without auth", async () => {
    const { env } = setup();
    const res = await handleRequest(get("/health", false), env);
    expect(res.status).toBe(200);
  });

  it("refuses data routes without the admin token", async () => {
    const { env } = setup();
    expect((await handleRequest(get("/v1/activities", false), env)).status).toBe(401);
    const wrong = new Request("https://x.dev/v1/activities", { headers: { authorization: "Bearer nope" } });
    expect((await handleRequest(wrong, env)).status).toBe(401);
  });

  it("refuses everything but /health when ADMIN_TOKEN is not set", async () => {
    const { env } = setup({ ADMIN_TOKEN: undefined });
    expect((await handleRequest(get("/v1/activities"), env)).status).toBe(503);
  });

  it("lists activities in a date range, without raw JSON unless asked", async () => {
    const { env } = setup();
    const res = await handleRequest(get("/v1/activities?from=2026-12-05"), env);
    const body = (await res.json()) as { items: Array<Record<string, unknown>> };
    expect(body.items.map((i) => i["activity_id"])).toEqual([2]);
    expect(body.items[0]).not.toHaveProperty("raw_json");

    const raw = (await (await handleRequest(get("/v1/activities?include=raw&limit=1"), env)).json()) as {
      items: Array<{ raw: unknown }>;
    };
    expect(raw.items[0]?.raw).toEqual({ activityId: 2 });
  });

  it("validates query parameters", async () => {
    const { env } = setup();
    expect((await handleRequest(get("/v1/hrv?from=2026-13-01"), env)).status).toBe(400);
    expect((await handleRequest(get("/v1/hrv?limit=0"), env)).status).toBe(400);
  });

  it("serves daily tables", async () => {
    const { env } = setup();
    const body = (await (await handleRequest(get("/v1/hrv?to=2026-12-01"), env)).json()) as {
      items: Array<Record<string, unknown>>;
    };
    expect(body.items).toEqual([{ calendar_date: "2026-12-01", weekly_avg_ms: null, last_night_avg_ms: 50, last_night_5min_high_ms: null, status: null, fetched_at: "x" }]);
  });

  it("returns a stored activity file from R2", async () => {
    const r2 = new FakeR2();
    r2.objects.set("activities/1.zip", new Uint8Array([80, 75]));
    const { env } = setup({ FIT_BUCKET: r2 as unknown as R2Bucket });
    const res = await handleRequest(get("/v1/activities/1/file"), env);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([80, 75]));
    expect((await handleRequest(get("/v1/activities/2/file"), env)).status).toBe(404);
  });

  it("lists raw payloads of one source", async () => {
    const { db, env } = setup();
    db.sqlite.exec(`INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES
      ('daily_summary', '2026-12-19', '2026-12-19', '{"totalSteps":12000}', 'x'),
      ('weight', '2026-12-19#1', '2026-12-19', '{"weight":68000}', 'x')`);
    const body = (await (await handleRequest(get("/v1/payloads?source=daily_summary"), env)).json()) as {
      items: Array<{ key: string; raw: unknown }>;
    };
    expect(body.items).toEqual([{ key: "2026-12-19", calendar_date: "2026-12-19", fetched_at: "x", raw: { totalSteps: 12000 } }]);
    expect((await handleRequest(get("/v1/payloads?source=x;drop"), env)).status).toBe(400);
  });

  it("runs a manual sync on POST /sync only", async () => {
    const { env } = setup({ GARMIN_PERSONAL_API_KEY: "test-key" });
    expect((await handleRequest(get("/sync"), env)).status).toBe(405);
    const g = fakeGarmin([TOKEN_ROUTE, [/./, () => jsonResponse([])]]);
    const req = new Request("https://x.dev/sync", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` } });
    const res = await handleRequest(req, env, { fetchImpl: g.fetchImpl, now: new Date("2026-12-20T03:00:00Z") });
    expect(res.status).toBe(200);
    const report = (await res.json()) as { status: string };
    // 90 days of per-day streams need more calls than one run allows, so the first run is partial.
    expect(["ok", "partial"]).toContain(report.status);
    const runs = (await (await handleRequest(get("/v1/sync/runs"), env)).json()) as { items: Array<{ trigger: string }> };
    expect(runs.items[0]?.trigger).toBe("manual");
  });
});
