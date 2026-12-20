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
  stoppedEarly?: string;
}

/** Fetch one date window of a stream and write it. Returns rows written. */
type WindowSync = (client: GarminClient, db: D1Database, from: string, to: string, now: string) => Promise<number>;

const STREAMS: Array<{ stream: Stream; maxDays: number; sync: WindowSync }> = [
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
    const start = synced ? maxDate(firstDate, addDays(synced, 1 - cfg.overlapDays)) : firstDate;
    const sr: StreamReport = { stream: def.stream, windows: [], syncedThrough: synced, caughtUp: false };
    report.streams.push(sr);
    if (stop) continue;

    try {
      for (const w of dateWindows(start, today, def.maxDays)) {
        const rows = await def.sync(client, env.DB, w.from, w.to, now);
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
  else if (failures > 0 || stop || report.fit.error) report.status = "partial";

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
