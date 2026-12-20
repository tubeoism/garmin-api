import { readConfig, type SyncConfig } from "../config";
import { addDays, dateWindows, maxDate, todayIn } from "../dates";
import {
  finishRun, getSyncedThrough, markFit, pendingFitActivities, setSyncedThrough, startRun,
  upsertActivities, upsertBodyBattery, upsertHrv, upsertSleep, type Stream,
} from "../db";
import type { Env } from "../env";
import { GarminApiError, GarminClient, RequestBudgetExceeded, type FetchLike } from "../garmin/client";
import { ACTIVITY_PAGE_SIZE, MAX_WINDOW_DAYS, PATHS } from "../garmin/endpoints";
import { parseActivities, parseBodyBattery, parseHrv, parseSleep } from "./parse";
import { splitRange, upsertPayloads } from "./payloads";

export interface StreamReport {
  stream: Stream;
  windows: Array<{ from: string; to: string; rows: number }>;
  syncedThrough: string | null;
  caughtUp: boolean;
  error?: string;
}

export interface SyncReport {
  runId: number;
  status: "ok" | "partial" | "error";
  today: string;
  requestsMade: number;
  streams: StreamReport[];
  fit: { stored: number; failed: number; pending: number; skippedNoBucket: boolean; error?: string };
  details: { stored: number; pending: number; error?: string };
  stoppedEarly?: string;
}

/** Fetch one date window of a stream and write it. Returns rows written. */
type WindowSync = (client: GarminClient, db: D1Database, from: string, to: string, now: string) => Promise<number>;

interface StreamDef {
  stream: Stream;
  /** Largest window per call; 1 means one call per day. */
  maxDays: number;
  sync: WindowSync;
  /** How far back the first sync reaches; defaults to BACKFILL_DAYS. */
  backfillDays?: (cfg: SyncConfig) => number;
  /** Recent days fetched again every run; defaults to OVERLAP_DAYS. 0 = once per day. */
  overlapDays?: number;
  /** Garmin answers 404 when a day or device has no such data: count it as an empty window. */
  missingIsEmpty?: boolean;
}

/** A range endpoint stored item by item in the payloads table. */
function rangePayload(source: string, maxDays: number, call: (c: GarminClient, from: string, to: string) => Promise<unknown>, byId = false): StreamDef {
  return {
    stream: source,
    maxDays,
    missingIsEmpty: true,
    sync: async (client, db, from, to, now) => {
      const items = splitRange(await call(client, from, to), from, to, { byId });
      await upsertPayloads(db, source, items, now);
      return items.length;
    },
  };
}

/** A per-day endpoint (one call per date) stored under that date. */
function dayPayload(source: string, call: (c: GarminClient, date: string) => Promise<unknown>, opts: Partial<StreamDef> = {}): StreamDef {
  return {
    stream: source,
    maxDays: 1,
    missingIsEmpty: true,
    ...opts,
    sync: async (client, db, from, _to, now) => {
      const body = await call(client, from);
      if (body === null || body === undefined) return 0;
      await upsertPayloads(db, source, [{ key: from, calendarDate: from, raw: body }], now);
      return 1;
    },
  };
}

/** A snapshot that changes rarely (settings, zones): fetched once a day, kept as 'latest'. */
function snapshotPayload(source: string, path: string): StreamDef {
  return {
    stream: source,
    maxDays: 1,
    backfillDays: () => 1,
    overlapDays: 0,
    missingIsEmpty: true,
    sync: async (client, db, from, _to, now) => {
      const body = await client.getJson(path);
      if (body === null || body === undefined) return 0;
      await upsertPayloads(db, source, [{ key: "latest", calendarDate: from, raw: body }], now);
      return 1;
    },
  };
}

const STREAMS: StreamDef[] = [
  {
    stream: "activities",
    maxDays: MAX_WINDOW_DAYS.activities,
    sync: async (client, db, from, to, now) => {
      let total = 0;
      for (let start = 0; ; start += ACTIVITY_PAGE_SIZE) {
        const body = await client.getJson(PATHS.activitySearch, {
          start, limit: ACTIVITY_PAGE_SIZE, startDate: from, endDate: to,
        });
        const rows = parseActivities(body);
        await upsertActivities(db, rows, now);
        total += rows.length;
        if (rows.length < ACTIVITY_PAGE_SIZE) break;
      }
      return total;
    },
  },
  {
    stream: "sleep",
    maxDays: MAX_WINDOW_DAYS.sleep,
    sync: async (client, db, from, to, now) => {
      const rows = parseSleep(await client.getJson(PATHS.sleepSummaries, { startDate: from, endDate: to }));
      await upsertSleep(db, rows, now);
      return rows.length;
    },
  },
  {
    stream: "hrv",
    maxDays: MAX_WINDOW_DAYS.hrv,
    sync: async (client, db, from, to, now) => {
      const rows = parseHrv(await client.getJson(PATHS.hrvSummaries(from, to)));
      await upsertHrv(db, rows, now);
      return rows.length;
    },
  },
  {
    stream: "body_battery",
    maxDays: MAX_WINDOW_DAYS.body_battery,
    sync: async (client, db, from, to, now) => {
      const rows = parseBodyBattery(await client.getJson(PATHS.bodyBatteryDaily, { startDate: from, endDate: to }));
      await upsertBodyBattery(db, rows, now);
      return rows.length;
    },
  },
  rangePayload("daily_summary", 31, (c, from, to) => c.getJson(PATHS.dailySummaries, { startDate: from, endDate: to })),
  rangePayload("weight", 31, (c, from, to) => c.getJson(PATHS.weightRange(from, to), { includeAll: "true" }), true),
  rangePayload("wellness_activity", 31, (c, from, to) => c.getJson(PATHS.wellnessActivities(from, to)), true),
  dayPayload("fitness_age", (c, d) => c.getJson(PATHS.fitnessAge(d)), { backfillDays: () => 1, overlapDays: 0 }),
  snapshotPayload("heart_rate_zones", PATHS.heartRateZones),
  snapshotPayload("user_profile", PATHS.userProfileSettings),
  dayPayload("spo2", (c, d) => c.getJson(PATHS.spo2(d)), { backfillDays: (cfg) => cfg.spo2Days, overlapDays: 1 }),
  dayPayload("sleep_detail", (c, d) => c.getJson(PATHS.sleepDetail, { date: d }), {
    backfillDays: (cfg) => cfg.sleepDetailDays,
    overlapDays: 2,
  }),
];

/** Errors that should end the whole run instead of only the current stream. */
function isRunStopper(err: unknown): string | null {
  if (err instanceof RequestBudgetExceeded) return "request budget used up";
  if (err instanceof GarminApiError && err.isRateLimited) {
    return `rate limited by Garmin${err.retryAfterSeconds !== null ? ` (retry after ${err.retryAfterSeconds}s)` : ""}`;
  }
  if (err instanceof GarminApiError && err.path.includes("personalapitoken")) {
    return `token request refused (${err.status}); check GARMIN_PERSONAL_API_KEY`;
  }
  return null;
}

function describe(err: unknown): string {
  if (err instanceof GarminApiError) return `${err.status} on ${err.path}`;
  return err instanceof Error ? err.message : String(err);
}

export interface RunSyncOptions {
  trigger: "cron" | "manual";
  now?: Date;
  fetchImpl?: FetchLike;
  config?: SyncConfig;
}

/**
 * One sync pass. Each stream resumes from where the last run stopped, refetches
 * the last few days (today's numbers keep changing), and moves forward in date
 * windows until it reaches today or the run's request budget runs out. A long
 * backfill therefore spreads over several runs on its own.
 */
export async function runSync(env: Env, opts: RunSyncOptions): Promise<SyncReport> {
  const cfg = opts.config ?? readConfig(env);
  const nowDate = opts.now ?? new Date();
  const now = nowDate.toISOString();
  const today = todayIn(cfg.timeZone, nowDate);
  const runId = await startRun(env.DB, opts.trigger, now);

  const report: SyncReport = {
    runId,
    status: "ok",
    today,
    requestsMade: 0,
    streams: [],
    fit: { stored: 0, failed: 0, pending: 0, skippedNoBucket: !env.FIT_BUCKET },
    details: { stored: 0, pending: 0 },
  };

  let client: GarminClient;
  try {
    client = new GarminClient({
      apiKey: env.GARMIN_PERSONAL_API_KEY ?? "",
      baseUrl: cfg.baseUrl,
      maxRequests: cfg.maxRequestsPerRun,
      fetchImpl: opts.fetchImpl,
    });
  } catch (err) {
    report.status = "error";
    report.stoppedEarly = describe(err);
    await finishRun(env.DB, runId, report.status, 0, report, new Date().toISOString());
    return report;
  }

  let stop: string | null = null;
  const firstDate = addDays(today, 1 - cfg.backfillDays);

  for (const def of STREAMS) {
    const synced = await getSyncedThrough(env.DB, def.stream);
    const streamFirst = def.backfillDays ? addDays(today, 1 - Math.min(def.backfillDays(cfg), cfg.backfillDays)) : firstDate;
    const overlap = def.overlapDays ?? cfg.overlapDays;
    const start = synced ? maxDate(streamFirst, addDays(synced, 1 - overlap)) : streamFirst;
    const sr: StreamReport = { stream: def.stream, windows: [], syncedThrough: synced, caughtUp: false };
    report.streams.push(sr);
    if (stop) continue;

    try {
      for (const w of dateWindows(start, today, def.maxDays)) {
        let rows = 0;
        try {
          rows = await def.sync(client, env.DB, w.from, w.to, now);
        } catch (err) {
          if (!(def.missingIsEmpty && err instanceof GarminApiError && err.status === 404)) throw err;
        }
        await setSyncedThrough(env.DB, def.stream, w.to, now);
        sr.windows.push({ ...w, rows });
        sr.syncedThrough = w.to > (sr.syncedThrough ?? "") ? w.to : sr.syncedThrough;
      }
      sr.caughtUp = true;
    } catch (err) {
      sr.error = describe(err);
      stop = isRunStopper(err);
    }
  }

  if (!stop) {
    try {
      await syncActivityDetails(env, client, cfg, report, now);
    } catch (err) {
      report.details.error = describe(err);
      stop = isRunStopper(err);
    }
  }

  if (!stop) {
    try {
      await syncFitFiles(env, client, cfg, report);
    } catch (err) {
      report.fit.error = describe(err);
      stop = isRunStopper(err);
    }
  }

  report.requestsMade = client.requestsMade;
  if (stop) report.stoppedEarly = stop;
  const failures = report.streams.filter((s) => s.error).length;
  const progressed = report.streams.some((s) => s.windows.length > 0) || report.fit.stored > 0;
  if (!progressed && (failures > 0 || stop)) report.status = "error";
  else if (failures > 0 || stop || report.fit.error || report.details.error) report.status = "partial";

  await finishRun(env.DB, runId, report.status, report.requestsMade, report, new Date().toISOString());
  return report;
}

/** Download original activity files (ZIP with the FIT file) into R2, newest first. */
async function syncFitFiles(env: Env, client: GarminClient, cfg: SyncConfig, report: SyncReport): Promise<void> {
  const bucket = env.FIT_BUCKET;
  const ids = await pendingFitActivities(env.DB, bucket ? cfg.maxFitPerRun : 0);
  if (bucket) {
    for (const id of ids) {
      if (client.requestsLeft < 1) break;
      try {
        const bytes = await client.getBytes(PATHS.activityDownload(id));
        const key = `activities/${id}.zip`;
        await bucket.put(key, bytes, { httpMetadata: { contentType: "application/zip" } });
        await markFit(env.DB, id, "stored", key, bytes.byteLength);
        report.fit.stored += 1;
      } catch (err) {
        if (err instanceof GarminApiError && (err.status === 404 || err.status === 403)) {
          await markFit(env.DB, id, "failed", null, null);
          report.fit.failed += 1;
          continue;
        }
        throw err;
      }
    }
  }
  const left = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM activities WHERE fit_status = 'pending'")
    .first<{ n: number }>();
  report.fit.pending = left?.n ?? 0;
}

/** Full activity records for activities that do not have one yet, newest first. */
async function syncActivityDetails(env: Env, client: GarminClient, cfg: SyncConfig, report: SyncReport, now: string): Promise<void> {
  const pendingSql = `FROM activities a LEFT JOIN payloads p ON p.source = 'activity_detail' AND p.key = CAST(a.activity_id AS TEXT)
    WHERE p.key IS NULL`;
  const res = await env.DB
    .prepare(`SELECT a.activity_id, substr(a.start_time_local, 1, 10) AS d ${pendingSql} ORDER BY a.start_time_gmt DESC LIMIT ?1`)
    .bind(cfg.maxDetailPerRun)
    .all<{ activity_id: number; d: string | null }>();
  for (const row of res.results ?? []) {
    if (client.requestsLeft < 1) break;
    let body: unknown;
    try {
      body = await client.getJson(PATHS.activityDetail(row.activity_id));
    } catch (err) {
      // Keep a marker so a refused record is not asked for again on every run.
      if (err instanceof GarminApiError && (err.status === 404 || err.status === 403)) body = { unavailable: err.status };
      else throw err;
    }
    await upsertPayloads(env.DB, "activity_detail", [{ key: String(row.activity_id), calendarDate: row.d, raw: body }], now);
    report.details.stored += 1;
  }
  const left = await env.DB.prepare(`SELECT COUNT(*) AS n ${pendingSql}`).first<{ n: number }>();
  report.details.pending = left?.n ?? 0;
}
