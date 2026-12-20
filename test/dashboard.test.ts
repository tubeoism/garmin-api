import { describe, expect, it } from "vitest";
import { PAGE_HTML } from "../src/dashboard/page";
import type { Env } from "../src/env";
import { buildDashboard, isRun, weekStart } from "../src/http/dashboard-data";
import { handleRequest } from "../src/http/routes";
import { asD1, migratedDb } from "./helpers/d1";

const NOW = new Date("2026-12-20T03:00:00Z"); // Sunday 20/12 in Hanoi

function seeded() {
  const db = migratedDb();
  db.sqlite.exec(`
    INSERT INTO activities (activity_id, activity_name, activity_type, start_time_local, distance_m, duration_s, avg_hr, elevation_gain_m, raw_json, fetched_at) VALUES
      (1, 'Easy', 'running', '2026-12-19 06:00:00', 8000, 2880, 135, 40, '{}', 'x'),
      (2, 'Trail', 'trail_running', '2026-12-15 05:30:00', 21000, 9000, 148, 1100, '{}', 'x'),
      (3, 'Rope', 'jump_rope', '2026-12-18 19:00:00', NULL, 900, 120, NULL, '{}', 'x'),
      (4, 'Old run', 'running', '2026-12-08 06:00:00', 10000, 3600, 140, 20, '{}', 'x'),
      (5, 'Too old', 'running', '2026-01-01 06:00:00', 5000, 1800, 130, 0, '{}', 'x');
    INSERT INTO sleep_daily (calendar_date, total_sleep_s, sleep_score, raw_json, fetched_at) VALUES
      ('2026-12-18', 25200, 80, '{}', 'x'), ('2026-12-19', 21600, 70, '{}', 'x'), ('2026-12-01', 18000, 60, '{}', 'x');
    INSERT INTO hrv_daily (calendar_date, last_night_avg_ms, weekly_avg_ms, status, raw_json, fetched_at) VALUES
      ('2026-12-19', 52.4, 50, 'BALANCED', '{}', 'x'), ('2026-12-20', NULL, 50, NULL, '{}', 'x');
    INSERT INTO body_battery_daily (calendar_date, highest, lowest, raw_json, fetched_at) VALUES
      ('2026-12-19', 88, 20, '{}', 'x'), ('2026-12-20', NULL, NULL, '{}', 'x');
    INSERT INTO sync_runs (trigger, started_at, finished_at, status) VALUES ('cron', '2026-12-20T02:17:00Z', '2026-12-20T02:17:10Z', 'ok');
  `);
  return db;
}

describe("dashboard data", () => {
  it("finds Monday of the week and running types", () => {
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday -> Monday before
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(isRun("trail_running")).toBe(true);
    expect(isRun("jump_rope")).toBe(false);
    expect(isRun(null)).toBe(false);
  });

  it("builds tiles, weekly running volume and series for the range", async () => {
    const d = await buildDashboard(asD1(seeded()), "Asia/Ho_Chi_Minh", 30, NOW);
    expect(d.range).toEqual({ from: "2026-11-21", to: "2026-12-20", days: 30 });
    // Last 7 days (14/12..20/12): runs of 8 km and 21 km; the rope session is not a run.
    expect(d.tiles).toMatchObject({ runKm7d: 29, runs7d: 2, sleepHours7d: 6.5 });
    expect(d.tiles.hrvLast).toEqual({ date: "2026-12-19", value: 52, status: "BALANCED" });
    expect(d.tiles.bodyBatteryToday).toEqual({ date: "2026-12-19", highest: 88, lowest: 20 });
    // Weeks are zero-filled from the Monday before the range start.
    expect(d.weeklyRuns[0]?.weekStart).toBe("2026-11-16");
    expect(d.weeklyRuns.find((w) => w.weekStart === "2026-12-14")).toEqual({ weekStart: "2026-12-14", km: 29, runs: 2 });
    expect(d.weeklyRuns.find((w) => w.weekStart === "2026-12-07")).toEqual({ weekStart: "2026-12-07", km: 10, runs: 1 });
    expect(d.weeklyRuns.at(-1)?.weekStart).toBe("2026-12-14");
    expect(d.sleep.map((x) => x.date)).toEqual(["2026-12-01", "2026-12-18", "2026-12-19"]);
    expect(d.recent.map((a) => a.id)).toEqual([1, 3, 2, 4]);
    expect(d.recent[0]).toMatchObject({ km: 8, durationMin: 48, avgHr: 135 });
    expect(d.byType[0]).toEqual({ type: "running", count: 2, km: 18 });
    expect(d.lastSync).toEqual({ finishedAt: "2026-12-20T02:17:10Z", status: "ok" });
  });

  it("copes with an empty database", async () => {
    const d = await buildDashboard(asD1(migratedDb()), "Asia/Ho_Chi_Minh", 7, NOW);
    expect(d.tiles).toEqual({ runKm7d: 0, runs7d: 0, sleepHours7d: null, hrvLast: null, bodyBatteryToday: null });
    expect(d.recent).toEqual([]);
    expect(d.lastSync).toBeNull();
  });
});

describe("dashboard routes", () => {
  const env = (): Env => ({ DB: asD1(seeded()), ADMIN_TOKEN: "t0k" });
  const req = (path: string, auth = false) =>
    new Request(`https://x.dev${path}`, { headers: auth ? { authorization: "Bearer t0k" } : {} });

  it("serves the page without auth, with a fresh nonce bound to the CSP", async () => {
    const res = await handleRequest(req("/"), env());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    const html = await res.text();
    expect(html).not.toContain("__NONCE__");
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(csp).toContain("default-src 'none'");
    const again = await handleRequest(req("/dashboard"), env());
    expect(again.headers.get("content-security-policy")).not.toBe(csp);
  });

  it("keeps data behind the token", async () => {
    expect((await handleRequest(req("/v1/dashboard"), env())).status).toBe(401);
    const res = await handleRequest(req("/v1/dashboard?days=30", true), env(), { now: NOW });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tiles: { runs7d: number } };
    expect(body.tiles.runs7d).toBe(2);
    expect((await handleRequest(req("/v1/dashboard?days=3", true), env())).status).toBe(400);
  });

  it("ships a script that parses and never writes data as HTML", () => {
    const script = /<script nonce="__NONCE__">([\s\S]*?)<\/script>/.exec(PAGE_HTML)?.[1] ?? "";
    expect(script.length).toBeGreaterThan(1000);
    expect(() => new Function(script)).not.toThrow();
    expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });
});
