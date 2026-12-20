import type { Env } from "./env";

export interface SyncConfig {
  baseUrl: string;
  timeZone: string;
  /** How many days back the first sync reaches. */
  backfillDays: number;
  /** How many recent days every run fetches again (today's data keeps changing). */
  overlapDays: number;
  /** Hard cap on Garmin HTTP calls per run (Workers Free allows 50 subrequests). */
  maxRequestsPerRun: number;
  /** How many original activity files to download per run. */
  maxFitPerRun: number;
  /** How many activity detail records to fetch per run. */
  maxDetailPerRun: number;
  /** How far back the per-night sleep detail reaches (one call per night). */
  sleepDetailDays: number;
  /** How far back the per-day SpO2 reaches (one call per day). */
  spo2Days: number;
}

export const DEFAULT_BASE_URL = "https://personal.connectapi.garmin.com";

function intVar(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function readConfig(env: Env): SyncConfig {
  return {
    baseUrl: (env.GARMIN_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    timeZone: env.LOCAL_TZ?.trim() || "Asia/Ho_Chi_Minh",
    backfillDays: intVar(env.BACKFILL_DAYS, 90, 1, 3650),
    overlapDays: intVar(env.OVERLAP_DAYS, 3, 1, 31),
    maxRequestsPerRun: intVar(env.MAX_GARMIN_REQUESTS_PER_RUN, 40, 2, 1000),
    maxFitPerRun: intVar(env.MAX_FIT_PER_RUN, 5, 0, 100),
    maxDetailPerRun: intVar(env.MAX_DETAIL_PER_RUN, 8, 0, 100),
    sleepDetailDays: intVar(env.SLEEP_DETAIL_DAYS, 30, 1, 3650),
    spo2Days: intVar(env.SPO2_DAYS, 30, 1, 3650),
  };
}
