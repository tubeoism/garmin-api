import { isIsoDate } from "../dates";
import { parseActivities, parseBodyBattery, parseHrv, parseSleep } from "../sync/parse";

/**
 * POST /v1/import: rows the desktop client read from a Garmin account data export.
 *
 * The client turns each export item into the same JSON shape the Personal API returns
 * (and keeps the original under `_export`), so the same parsers fill the same columns.
 *
 * Modes:
 * - "fill" (default): data already on the server always wins. Every insert is
 *   `ON CONFLICT DO NOTHING`, so an import only fills activities and days that are still empty.
 * - "overwrite" (dangerous, chosen by the user): the imported item replaces the row with the same
 *   key. Rows the batch does not name are left alone, and a stored activity file stays linked.
 * Either way, a later API sync of a day inside its window replaces that day again.
 *
 * "Replace everything" is a purge (POST /v1/import/purge, with a typed confirmation) followed
 * by a fill.
 */

/** Largest request body accepted, in bytes. The client sends far smaller batches. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
/** Most items accepted in one request, all streams together. */
export const MAX_IMPORT_ITEMS = 500;

/** Payload sources an import may write. The API's own snapshot sources are left to the API. */
export const IMPORT_PAYLOAD_SOURCES = new Set([
  "daily_summary",
  "weight",
  "export_training_readiness",
  "export_race_predictions",
  "export_training_history",
  "export_health_status",
  "export_vo2max",
]);

export type ImportMode = "fill" | "overwrite";

export interface ImportCounts {
  received: number;
  /** New rows. */
  inserted: number;
  /** Rows that already existed and were replaced ("overwrite" mode only). */
  replaced: number;
  /** Rows that already existed and were kept ("fill" mode). */
  existing: number;
  rejected: number;
}

export interface ImportReport {
  batchId: string | null;
  mode: ImportMode;
  activities: ImportCounts;
  sleep: ImportCounts;
  hrv: ImportCounts;
  bodyBattery: ImportCounts;
  payloads: ImportCounts;
  /** First few reasons for rejected items, for the client to show. */
  problems: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function counts(received: number): ImportCounts {
  return { received, inserted: 0, replaced: 0, existing: 0, rejected: 0 };
}

export class ImportError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Raw items of one stream: an array of objects, each wrapping the API-shaped item as `raw`. */
function rawList(body: Obj, field: string): Obj[] {
  const v = body[field];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new ImportError(400, `${field} must be an array`);
  return v.map((item, i) => {
    if (!isObj(item) || !isObj(item["raw"])) throw new ImportError(400, `${field}[${i}].raw must be an object`);
    return item["raw"];
  });
}

interface PayloadInput {
  source: string;
  key: string;
  calendarDate: string | null;
  raw: Obj;
}

function payloadList(body: Obj, problems: string[], c: ImportCounts): PayloadInput[] {
  const v = body["payloads"];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new ImportError(400, "payloads must be an array");
  const out: PayloadInput[] = [];
  v.forEach((item, i) => {
    const bad = (why: string) => {
      c.rejected += 1;
      if (problems.length < 20) problems.push(`payloads[${i}]: ${why}`);
    };
    if (!isObj(item) || !isObj(item["raw"])) return bad("raw must be an object");
    const source = item["source"];
    const key = item["key"];
    const date = item["calendarDate"] ?? null;
    if (typeof source !== "string" || !IMPORT_PAYLOAD_SOURCES.has(source)) return bad("source not accepted for import");
    if (typeof key !== "string" || key.length < 1 || key.length > 80) return bad("key must be 1-80 characters");
    if (date !== null && (typeof date !== "string" || !isIsoDate(date))) return bad("calendarDate must be YYYY-MM-DD");
    out.push({ source, key, calendarDate: date as string | null, raw: item["raw"] });
  });
  return out;
}

/**
 * Write rows in D1 batches. `keys` are the rows' primary keys, used to tell new rows from
 * existing ones before writing (D1 reports one change for an insert and for an update alike).
 */
async function writeAll(
  db: D1Database,
  existingSql: string,
  keys: Array<string | number>,
  statements: D1PreparedStatement[],
  c: ImportCounts,
  mode: ImportMode,
  extraBind: Array<string | number> = [],
): Promise<void> {
  const BATCH = 50;
  for (let i = 0; i < statements.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH);
    const found = await db
      .prepare(existingSql)
      .bind(JSON.stringify(slice), ...extraBind)
      .all<{ k: string | number }>();
    const had = new Set((found.results ?? []).map((r) => String(r.k)));
    await db.batch(statements.slice(i, i + BATCH));
    for (const k of slice) {
      if (!had.has(String(k))) c.inserted += 1;
      else if (mode === "overwrite") c.replaced += 1;
      else c.existing += 1;
    }
  }
}

/** Keep the last row for each key, counting the dropped duplicates as already handled. */
function uniqueBy<T>(rows: T[], key: (r: T) => string | number, c: ImportCounts): T[] {
  const map = new Map<string | number, T>();
  for (const r of rows) map.set(key(r), r);
  c.existing += rows.length - map.size;
  return [...map.values()];
}

function markRejected(c: ImportCounts, parsed: number, problems: string[], stream: string): void {
  const dropped = c.received - parsed;
  if (dropped > 0) {
    c.rejected += dropped;
    if (problems.length < 20) problems.push(`${stream}: ${dropped} item(s) without a usable id or date`);
  }
}

export async function importBatch(db: D1Database, body: unknown, now: string): Promise<ImportReport> {
  if (!isObj(body)) throw new ImportError(400, "body must be a JSON object");
  const batchId = typeof body["batchId"] === "string" ? body["batchId"].slice(0, 80) : null;
  const modeRaw = body["mode"] ?? "fill";
  if (modeRaw !== "fill" && modeRaw !== "overwrite") throw new ImportError(400, 'mode must be "fill" or "overwrite"');
  const mode: ImportMode = modeRaw;
  const problems: string[] = [];

  const acts = rawList(body, "activities");
  const sleep = rawList(body, "sleep");
  const hrv = rawList(body, "hrv");
  const bb = rawList(body, "bodyBattery");
  const payloadCounts = counts(Array.isArray(body["payloads"]) ? body["payloads"].length : 0);
  const total = acts.length + sleep.length + hrv.length + bb.length + payloadCounts.received;
  if (total > MAX_IMPORT_ITEMS) throw new ImportError(413, `at most ${MAX_IMPORT_ITEMS} items per request`);
  const payloads = payloadList(body, problems, payloadCounts);

  const report: ImportReport = {
    batchId,
    mode,
    activities: counts(acts.length),
    sleep: counts(sleep.length),
    hrv: counts(hrv.length),
    bodyBattery: counts(bb.length),
    payloads: payloadCounts,
    problems,
  };

  // Activities: same parser as the sync. fit_status starts 'pending', so the hourly sync
  // fetches the original file of an imported activity from the API as it does for its own.
  const actParsed = parseActivities(acts);
  markRejected(report.activities, actParsed.length, problems, "activities");
  const actRows = uniqueBy(actParsed, (r) => r.activity_id, report.activities);
  // In overwrite mode fit_status / fit_r2_key stay as they are, so a stored file stays stored.
  const actConflict =
    mode === "overwrite"
      ? `DO UPDATE SET
          activity_name = excluded.activity_name, activity_type = excluded.activity_type,
          start_time_local = excluded.start_time_local, start_time_gmt = excluded.start_time_gmt,
          distance_m = excluded.distance_m, duration_s = excluded.duration_s,
          moving_duration_s = excluded.moving_duration_s, elevation_gain_m = excluded.elevation_gain_m,
          elevation_loss_m = excluded.elevation_loss_m, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr,
          calories = excluded.calories, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`
      : "DO NOTHING";
  await writeAll(
    db,
    "SELECT activity_id AS k FROM activities WHERE activity_id IN (SELECT value FROM json_each(?1))",
    actRows.map((r) => r.activity_id),
    actRows.map((r) =>
      db
        .prepare(
          `INSERT INTO activities (activity_id, activity_name, activity_type, start_time_local, start_time_gmt,
             distance_m, duration_s, moving_duration_s, elevation_gain_m, elevation_loss_m, avg_hr, max_hr, calories,
             raw_json, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
           ON CONFLICT (activity_id) ${actConflict}`,
        )
        .bind(
          r.activity_id, r.activity_name, r.activity_type, r.start_time_local, r.start_time_gmt,
          r.distance_m, r.duration_s, r.moving_duration_s, r.elevation_gain_m, r.elevation_loss_m,
          r.avg_hr, r.max_hr, r.calories, r.raw_json, now,
        ),
    ),
    report.activities,
    mode,
  );

  const sleepParsed = parseSleep(sleep);
  markRejected(report.sleep, sleepParsed.length, problems, "sleep");
  const sleepRows = uniqueBy(sleepParsed, (r) => r.calendar_date, report.sleep);
  await writeAll(
    db,
    "SELECT calendar_date AS k FROM sleep_daily WHERE calendar_date IN (SELECT value FROM json_each(?1))",
    sleepRows.map((r) => r.calendar_date),
    sleepRows.map((r) =>
      db
        .prepare(
          `INSERT INTO sleep_daily (calendar_date, sleep_start_gmt, sleep_end_gmt, total_sleep_s, deep_sleep_s,
             light_sleep_s, rem_sleep_s, awake_s, sleep_score, raw_json, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
           ON CONFLICT (calendar_date) ${mode === "overwrite" ? `DO UPDATE SET sleep_start_gmt = excluded.sleep_start_gmt, sleep_end_gmt = excluded.sleep_end_gmt, total_sleep_s = excluded.total_sleep_s, deep_sleep_s = excluded.deep_sleep_s, light_sleep_s = excluded.light_sleep_s, rem_sleep_s = excluded.rem_sleep_s, awake_s = excluded.awake_s, sleep_score = excluded.sleep_score, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at` : "DO NOTHING"}`,
        )
        .bind(
          r.calendar_date, r.sleep_start_gmt, r.sleep_end_gmt, r.total_sleep_s, r.deep_sleep_s,
          r.light_sleep_s, r.rem_sleep_s, r.awake_s, r.sleep_score, r.raw_json, now,
        ),
    ),
    report.sleep,
    mode,
  );

  const hrvParsed = parseHrv(hrv);
  markRejected(report.hrv, hrvParsed.length, problems, "hrv");
  const hrvRows = uniqueBy(hrvParsed, (r) => r.calendar_date, report.hrv);
  await writeAll(
    db,
    "SELECT calendar_date AS k FROM hrv_daily WHERE calendar_date IN (SELECT value FROM json_each(?1))",
    hrvRows.map((r) => r.calendar_date),
    hrvRows.map((r) =>
      db
        .prepare(
          `INSERT INTO hrv_daily (calendar_date, weekly_avg_ms, last_night_avg_ms, last_night_5min_high_ms,
             status, raw_json, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT (calendar_date) ${mode === "overwrite" ? `DO UPDATE SET weekly_avg_ms = excluded.weekly_avg_ms, last_night_avg_ms = excluded.last_night_avg_ms, last_night_5min_high_ms = excluded.last_night_5min_high_ms, status = excluded.status, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at` : "DO NOTHING"}`,
        )
        .bind(r.calendar_date, r.weekly_avg_ms, r.last_night_avg_ms, r.last_night_5min_high_ms, r.status, r.raw_json, now),
    ),
    report.hrv,
    mode,
  );

  const bbParsed = parseBodyBattery(bb);
  markRejected(report.bodyBattery, bbParsed.length, problems, "bodyBattery");
  const bbRows = uniqueBy(bbParsed, (r) => r.calendar_date, report.bodyBattery);
  await writeAll(
    db,
    "SELECT calendar_date AS k FROM body_battery_daily WHERE calendar_date IN (SELECT value FROM json_each(?1))",
    bbRows.map((r) => r.calendar_date),
    bbRows.map((r) =>
      db
        .prepare(
          `INSERT INTO body_battery_daily (calendar_date, charged, drained, highest, lowest, raw_json, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT (calendar_date) ${mode === "overwrite" ? `DO UPDATE SET charged = excluded.charged, drained = excluded.drained, highest = excluded.highest, lowest = excluded.lowest, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at` : "DO NOTHING"}`,
        )
        .bind(r.calendar_date, r.charged, r.drained, r.highest, r.lowest, r.raw_json, now),
    ),
    report.bodyBattery,
    mode,
  );

  const bySource = new Map<string, PayloadInput[]>();
  for (const p of payloads) bySource.set(p.source, [...(bySource.get(p.source) ?? []), p]);
  for (const [source, items] of bySource) {
    // Last item wins when a batch names the same key twice.
    const unique = [...new Map(items.map((p) => [p.key, p])).values()];
    report.payloads.existing += items.length - unique.length;
    await writeAll(
      db,
      "SELECT key AS k FROM payloads WHERE key IN (SELECT value FROM json_each(?1)) AND source = ?2",
      unique.map((p) => p.key),
      unique.map((p) =>
        db
          .prepare(
            `INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (source, key) ${mode === "overwrite" ? "DO UPDATE SET calendar_date = excluded.calendar_date, raw_json = excluded.raw_json, fetched_at = excluded.fetched_at" : "DO NOTHING"}`,
          )
          .bind(p.source, p.key, p.calendarDate, JSON.stringify(p.raw), now),
      ),
      report.payloads,
      mode,
      [source],
    );
  }

  // Audit trail: one row per import request, kept apart from sync_runs so the dashboard's
  // "last sync" stays about the API.
  const { problems: _p, ...summary } = report;
  await db
    .prepare(
      `INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES ('import_log', ?1, ?2, ?3, ?4)
       ON CONFLICT (source, key) DO UPDATE SET raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`,
    )
    .bind(`${now}#${batchId ?? "-"}`.slice(0, 120), now.slice(0, 10), JSON.stringify({ ...summary, problems: problems.length }), now)
    .run();

  return report;
}

/** Per-stream row counts and date span, for the desktop client's status page and import plan. */
export async function coverage(db: D1Database): Promise<Record<string, { rows: number; first: string | null; last: string | null }>> {
  const [a, s, h, b, p] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n, MIN(substr(start_time_local, 1, 10)) AS f, MAX(substr(start_time_local, 1, 10)) AS l FROM activities").first<{ n: number; f: string | null; l: string | null }>(),
    db.prepare("SELECT COUNT(*) AS n, MIN(calendar_date) AS f, MAX(calendar_date) AS l FROM sleep_daily").first<{ n: number; f: string | null; l: string | null }>(),
    db.prepare("SELECT COUNT(*) AS n, MIN(calendar_date) AS f, MAX(calendar_date) AS l FROM hrv_daily").first<{ n: number; f: string | null; l: string | null }>(),
    db.prepare("SELECT COUNT(*) AS n, MIN(calendar_date) AS f, MAX(calendar_date) AS l FROM body_battery_daily").first<{ n: number; f: string | null; l: string | null }>(),
    db
      .prepare("SELECT source, COUNT(*) AS n, MIN(calendar_date) AS f, MAX(calendar_date) AS l FROM payloads WHERE source <> 'import_log' GROUP BY source ORDER BY source")
      .all<{ source: string; n: number; f: string | null; l: string | null }>(),
  ]);
  const one = (r: { n: number; f: string | null; l: string | null } | null) => ({ rows: r?.n ?? 0, first: r?.f ?? null, last: r?.l ?? null });
  const out: Record<string, { rows: number; first: string | null; last: string | null }> = {
    activities: one(a),
    sleep: one(s),
    hrv: one(h),
    body_battery: one(b),
  };
  for (const r of p.results ?? []) out[`payloads:${r.source}`] = one(r);
  return out;
}

/** Streams a purge may clear, and the table and date column behind each. Fixed here, never from input. */
const PURGE_TABLES: Record<string, { table: string; date: string; where?: string }> = {
  activities: { table: "activities", date: "substr(start_time_local, 1, 10)" },
  sleep: { table: "sleep_daily", date: "calendar_date" },
  hrv: { table: "hrv_daily", date: "calendar_date" },
  body_battery: { table: "body_battery_daily", date: "calendar_date" },
};
for (const source of IMPORT_PAYLOAD_SOURCES) {
  PURGE_TABLES[`payloads:${source}`] = { table: "payloads", date: "calendar_date", where: `source = '${source}'` };
}
export const PURGE_STREAMS = Object.keys(PURGE_TABLES);

/** The exact phrase a purge must carry, so a stray or replayed request cannot clear data. */
export function purgePhrase(from: string, to: string): string {
  return `XOA ${from} ${to}`;
}

export interface PurgeReport {
  dryRun: boolean;
  from: string;
  to: string;
  rows: Record<string, number>;
}

/**
 * POST /v1/import/purge: delete every row of the chosen streams whose date falls in [from, to].
 * Used by the client's "replace everything" import, after it has saved a local backup.
 * With dryRun it only counts. Without it, `confirm` must equal purgePhrase(from, to).
 * Original activity files in R2 are not deleted: an activity imported again is linked to a
 * fresh download by the sync.
 */
export async function purge(db: D1Database, body: unknown, now: string): Promise<PurgeReport> {
  if (!isObj(body)) throw new ImportError(400, "body must be a JSON object");
  const { from, to, streams, confirm } = body;
  const dryRun = body["dryRun"] === true;
  if (typeof from !== "string" || !isIsoDate(from) || typeof to !== "string" || !isIsoDate(to) || from > to) {
    throw new ImportError(400, "from and to must be YYYY-MM-DD with from <= to");
  }
  if (!Array.isArray(streams) || streams.length === 0) throw new ImportError(400, "streams must be a non-empty array");
  for (const st of streams) {
    if (typeof st !== "string" || !Object.hasOwn(PURGE_TABLES, st)) throw new ImportError(400, `unknown stream: ${String(st)}`);
  }
  if (!dryRun && confirm !== purgePhrase(from, to)) {
    throw new ImportError(409, `confirm must be exactly "${purgePhrase(from, to)}"`);
  }
  const rows: Record<string, number> = {};
  for (const st of streams as string[]) {
    const t = PURGE_TABLES[st]!;
    const where = `${t.date} BETWEEN ?1 AND ?2${t.where ? ` AND ${t.where}` : ""}`;
    if (dryRun) {
      const r = await db.prepare(`SELECT COUNT(*) AS n FROM ${t.table} WHERE ${where}`).bind(from, to).first<{ n: number }>();
      rows[st] = r?.n ?? 0;
    } else {
      const r = await db.prepare(`DELETE FROM ${t.table} WHERE ${where}`).bind(from, to).run();
      rows[st] = r.meta?.changes ?? 0;
    }
  }
  if (!dryRun) {
    await db
      .prepare(
        `INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES ('import_log', ?1, ?2, ?3, ?4)
         ON CONFLICT (source, key) DO UPDATE SET raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`,
      )
      .bind(`${now}#purge`, now.slice(0, 10), JSON.stringify({ purge: { from, to, rows } }), now)
      .run();
  }
  return { dryRun, from, to, rows };
}
