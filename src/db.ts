import type { ActivityRow, BodyBatteryRow, HrvRow, SleepRow } from "./sync/parse";

export type Stream = "activities" | "sleep" | "hrv" | "body_battery";

const BATCH = 50;

async function runInBatches(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH) {
    await db.batch(statements.slice(i, i + BATCH));
  }
}

export async function upsertActivities(db: D1Database, rows: ActivityRow[], fetchedAt: string): Promise<void> {
  // fit_status / fit_r2_key are left untouched on update so a stored file stays stored.
  const sql = `INSERT INTO activities (activity_id, activity_name, activity_type, start_time_local, start_time_gmt,
      distance_m, duration_s, moving_duration_s, elevation_gain_m, elevation_loss_m, avg_hr, max_hr, calories,
      raw_json, fetched_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
    ON CONFLICT (activity_id) DO UPDATE SET
      activity_name = excluded.activity_name, activity_type = excluded.activity_type,
      start_time_local = excluded.start_time_local, start_time_gmt = excluded.start_time_gmt,
      distance_m = excluded.distance_m, duration_s = excluded.duration_s,
      moving_duration_s = excluded.moving_duration_s, elevation_gain_m = excluded.elevation_gain_m,
      elevation_loss_m = excluded.elevation_loss_m, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr,
      calories = excluded.calories, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`;
  await runInBatches(
    db,
    rows.map((r) =>
      db.prepare(sql).bind(
        r.activity_id, r.activity_name, r.activity_type, r.start_time_local, r.start_time_gmt,
        r.distance_m, r.duration_s, r.moving_duration_s, r.elevation_gain_m, r.elevation_loss_m,
        r.avg_hr, r.max_hr, r.calories, r.raw_json, fetchedAt,
      ),
    ),
  );
}

export async function upsertSleep(db: D1Database, rows: SleepRow[], fetchedAt: string): Promise<void> {
  const sql = `INSERT INTO sleep_daily (calendar_date, sleep_start_gmt, sleep_end_gmt, total_sleep_s, deep_sleep_s,
      light_sleep_s, rem_sleep_s, awake_s, sleep_score, raw_json, fetched_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    ON CONFLICT (calendar_date) DO UPDATE SET
      sleep_start_gmt = excluded.sleep_start_gmt, sleep_end_gmt = excluded.sleep_end_gmt,
      total_sleep_s = excluded.total_sleep_s, deep_sleep_s = excluded.deep_sleep_s,
      light_sleep_s = excluded.light_sleep_s, rem_sleep_s = excluded.rem_sleep_s, awake_s = excluded.awake_s,
      sleep_score = excluded.sleep_score, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`;
  await runInBatches(
    db,
    rows.map((r) =>
      db.prepare(sql).bind(
        r.calendar_date, r.sleep_start_gmt, r.sleep_end_gmt, r.total_sleep_s, r.deep_sleep_s,
        r.light_sleep_s, r.rem_sleep_s, r.awake_s, r.sleep_score, r.raw_json, fetchedAt,
      ),
    ),
  );
}

export async function upsertHrv(db: D1Database, rows: HrvRow[], fetchedAt: string): Promise<void> {
  const sql = `INSERT INTO hrv_daily (calendar_date, weekly_avg_ms, last_night_avg_ms, last_night_5min_high_ms,
      status, raw_json, fetched_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT (calendar_date) DO UPDATE SET
      weekly_avg_ms = excluded.weekly_avg_ms, last_night_avg_ms = excluded.last_night_avg_ms,
      last_night_5min_high_ms = excluded.last_night_5min_high_ms, status = excluded.status,
      raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`;
  await runInBatches(
    db,
    rows.map((r) =>
      db.prepare(sql).bind(
        r.calendar_date, r.weekly_avg_ms, r.last_night_avg_ms, r.last_night_5min_high_ms, r.status,
        r.raw_json, fetchedAt,
      ),
    ),
  );
}

export async function upsertBodyBattery(db: D1Database, rows: BodyBatteryRow[], fetchedAt: string): Promise<void> {
  const sql = `INSERT INTO body_battery_daily (calendar_date, charged, drained, highest, lowest, raw_json, fetched_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT (calendar_date) DO UPDATE SET
      charged = excluded.charged, drained = excluded.drained, highest = excluded.highest,
      lowest = excluded.lowest, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`;
  await runInBatches(
    db,
    rows.map((r) =>
      db.prepare(sql).bind(r.calendar_date, r.charged, r.drained, r.highest, r.lowest, r.raw_json, fetchedAt),
    ),
  );
}

export async function getSyncedThrough(db: D1Database, stream: Stream): Promise<string | null> {
  const row = await db
    .prepare("SELECT synced_through FROM sync_state WHERE stream = ?1")
    .bind(stream)
    .first<{ synced_through: string | null }>();
  return row?.synced_through ?? null;
}

export async function setSyncedThrough(db: D1Database, stream: Stream, date: string, now: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sync_state (stream, synced_through, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (stream) DO UPDATE SET
         synced_through = MAX(COALESCE(sync_state.synced_through, ''), excluded.synced_through),
         updated_at = excluded.updated_at`,
    )
    .bind(stream, date, now)
    .run();
}

export async function startRun(db: D1Database, trigger: "cron" | "manual", now: string): Promise<number> {
  const row = await db
    .prepare("INSERT INTO sync_runs (trigger, started_at) VALUES (?1, ?2) RETURNING id")
    .bind(trigger, now)
    .first<{ id: number }>();
  if (!row) throw new Error("Could not record sync run");
  return row.id;
}

export async function finishRun(
  db: D1Database,
  id: number,
  status: "ok" | "partial" | "error",
  requestsMade: number,
  details: unknown,
  now: string,
): Promise<void> {
  await db
    .prepare("UPDATE sync_runs SET finished_at = ?1, status = ?2, requests_made = ?3, details_json = ?4 WHERE id = ?5")
    .bind(now, status, requestsMade, JSON.stringify(details), id)
    .run();
}

export async function pendingFitActivities(db: D1Database, limit: number): Promise<number[]> {
  const res = await db
    .prepare(
      "SELECT activity_id FROM activities WHERE fit_status = 'pending' ORDER BY start_time_gmt DESC, activity_id DESC LIMIT ?1",
    )
    .bind(limit)
    .all<{ activity_id: number }>();
  return (res.results ?? []).map((r) => r.activity_id);
}

export async function markFit(
  db: D1Database,
  activityId: number,
  status: "stored" | "failed",
  key: string | null,
  bytes: number | null,
): Promise<void> {
  await db
    .prepare("UPDATE activities SET fit_status = ?1, fit_r2_key = ?2, fit_bytes = ?3 WHERE activity_id = ?4")
    .bind(status, key, bytes, activityId)
    .run();
}
