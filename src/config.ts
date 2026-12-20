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
  };
}
