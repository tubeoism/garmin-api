export interface Env {
  /** D1 database holding all synced data. */
  DB: D1Database;
  /** Optional R2 bucket for original activity files (ZIP with the FIT file). */
  FIT_BUCKET?: R2Bucket;

  /** Secret: Garmin Connect Personal API key. Set with `wrangler secret put`. */
  GARMIN_PERSONAL_API_KEY?: string;
  /** Secret: bearer token protecting every route except /health. */
  ADMIN_TOKEN?: string;
  /** Optional secret: a second bearer token for the desktop client, with the same access. */
  CLIENT_TOKEN?: string;

  /** Plain vars (wrangler.jsonc). All optional, defaults in config.ts. */
  GARMIN_BASE_URL?: string;
  LOCAL_TZ?: string;
  BACKFILL_DAYS?: string;
  OVERLAP_DAYS?: string;
  MAX_GARMIN_REQUESTS_PER_RUN?: string;
  MAX_FIT_PER_RUN?: string;
  MAX_DETAIL_PER_RUN?: string;
  SLEEP_DETAIL_DAYS?: string;
  SPO2_DAYS?: string;
}
