import { addDays, todayIn } from "../dates";

/** Activity types counted as running (Garmin typeKeys). */
export function isRun(type: string | null): boolean {
  return !!type && /run/.test(type);
}

/** Monday of the ISO week containing `date` (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Mon = 0
  return addDays(date, -dow);
}

function round(n: number | null | undefined, digits = 1): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

interface ActivityRow {
  activity_id: number;
  activity_name: string | null;
  activity_type: string | null;
  start_time_local: string | null;
  distance_m: number | null;
  duration_s: number | null;
  avg_hr: number | null;
  elevation_gain_m: number | null;
}

export interface DashboardData {
  range: { from: string; to: string; days: number };
  tiles: {
    runKm7d: number;
    runs7d: number;
    sleepHours7d: number | null;
    hrvLast: { date: string; value: number | null; status: string | null } | null;
    bodyBatteryToday: { date: string; highest: number | null; lowest: number | null } | null;
  };
  weeklyRuns: Array<{ weekStart: string; km: number; runs: number }>;
  sleep: Array<{ date: string; hours: number | null; score: number | null }>;
  hrv: Array<{ date: string; lastNight: number | null; weeklyAvg: number | null; status: string | null }>;
  bodyBattery: Array<{ date: string; highest: number | null; lowest: number | null }>;
  byType: Array<{ type: string; count: number; km: number }>;
  recent: Array<{
    id: number; date: string | null; type: string | null; name: string | null;
    km: number | null; durationMin: number | null; avgHr: number | null; elevationM: number | null;
  }>;
  lastSync: { finishedAt: string | null; status: string } | null;
}

/** Everything the dashboard page shows, computed from D1 for the last `days` days. */
export async function buildDashboard(db: D1Database, timeZone: string, days: number, now = new Date()): Promise<DashboardData> {
  const to = todayIn(timeZone, now);
  const from = addDays(to, 1 - days);
  const weekFrom = addDays(to, -6);

  const [acts, sleep, hrv, bb, lastRun] = await Promise.all([
    db
      .prepare(
        `SELECT activity_id, activity_name, activity_type, start_time_local, distance_m, duration_s, avg_hr, elevation_gain_m
         FROM activities WHERE substr(start_time_local, 1, 10) BETWEEN ?1 AND ?2 ORDER BY start_time_local DESC`,
      )
      .bind(from, to)
      .all<ActivityRow>(),
    db
      .prepare("SELECT calendar_date, total_sleep_s, sleep_score FROM sleep_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date")
      .bind(from, to)
      .all<{ calendar_date: string; total_sleep_s: number | null; sleep_score: number | null }>(),
    db
      .prepare("SELECT calendar_date, last_night_avg_ms, weekly_avg_ms, status FROM hrv_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date")
      .bind(from, to)
      .all<{ calendar_date: string; last_night_avg_ms: number | null; weekly_avg_ms: number | null; status: string | null }>(),
    db
      .prepare("SELECT calendar_date, highest, lowest FROM body_battery_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date")
      .bind(from, to)
      .all<{ calendar_date: string; highest: number | null; lowest: number | null }>(),
    db
      .prepare("SELECT finished_at, status FROM sync_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1")
      .first<{ finished_at: string | null; status: string }>(),
  ]);

  const activities = acts.results ?? [];
  const runs = activities.filter((a) => isRun(a.activity_type));

  // Weekly running volume, zero-filled so empty weeks show as gaps in the bars.
  const weeks = new Map<string, { km: number; runs: number }>();
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) weeks.set(w, { km: 0, runs: 0 });
  for (const r of runs) {
    const date = r.start_time_local?.slice(0, 10);
    if (!date) continue;
    const bucket = weeks.get(weekStart(date));
    if (!bucket) continue;
    bucket.km += (r.distance_m ?? 0) / 1000;
    bucket.runs += 1;
  }

  const runs7 = runs.filter((r) => (r.start_time_local ?? "").slice(0, 10) >= weekFrom);
  const sleepRows = sleep.results ?? [];
  const sleep7 = sleepRows.filter((s) => s.calendar_date >= weekFrom && s.total_sleep_s !== null);
  const hrvRows = hrv.results ?? [];
  const lastHrv = [...hrvRows].reverse().find((h) => h.last_night_avg_ms !== null) ?? null;
  const bbRows = bb.results ?? [];
  const lastBb = [...bbRows].reverse().find((b) => b.highest !== null) ?? null;

  const typeMap = new Map<string, { count: number; km: number }>();
  for (const a of activities) {
    const t = a.activity_type ?? "other";
    const e = typeMap.get(t) ?? { count: 0, km: 0 };
    e.count += 1;
    e.km += (a.distance_m ?? 0) / 1000;
    typeMap.set(t, e);
  }

  return {
    range: { from, to, days },
    tiles: {
      runKm7d: round(runs7.reduce((s, r) => s + (r.distance_m ?? 0), 0) / 1000) ?? 0,
      runs7d: runs7.length,
      sleepHours7d: sleep7.length
        ? round(sleep7.reduce((s, r) => s + (r.total_sleep_s ?? 0), 0) / sleep7.length / 3600)
        : null,
      hrvLast: lastHrv ? { date: lastHrv.calendar_date, value: round(lastHrv.last_night_avg_ms, 0), status: lastHrv.status } : null,
      bodyBatteryToday: lastBb ? { date: lastBb.calendar_date, highest: lastBb.highest, lowest: lastBb.lowest } : null,
    },
    weeklyRuns: [...weeks.entries()].map(([w, v]) => ({ weekStart: w, km: round(v.km) ?? 0, runs: v.runs })),
    sleep: sleepRows.map((s) => ({
      date: s.calendar_date,
      hours: s.total_sleep_s === null ? null : round(s.total_sleep_s / 3600, 2),
      score: s.sleep_score,
    })),
    hrv: hrvRows.map((h) => ({ date: h.calendar_date, lastNight: h.last_night_avg_ms, weeklyAvg: h.weekly_avg_ms, status: h.status })),
    bodyBattery: bbRows.map((b) => ({ date: b.calendar_date, highest: b.highest, lowest: b.lowest })),
    byType: [...typeMap.entries()]
      .map(([type, v]) => ({ type, count: v.count, km: round(v.km) ?? 0 }))
      .sort((a, b) => b.count - a.count),
    recent: activities.slice(0, 15).map((a) => ({
      id: a.activity_id,
      date: a.start_time_local,
      type: a.activity_type,
      name: a.activity_name,
      km: a.distance_m === null ? null : round(a.distance_m / 1000, 2),
      durationMin: a.duration_s === null ? null : round(a.duration_s / 60, 0),
      avgHr: round(a.avg_hr, 0),
      elevationM: round(a.elevation_gain_m, 0),
    })),
    lastSync: lastRun ? { finishedAt: lastRun.finished_at, status: lastRun.status } : null,
  };
}
