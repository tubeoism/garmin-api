-- garmin-api: initial schema.
-- Every data table keeps the raw JSON returned by Garmin (raw_json) next to the
-- parsed columns, so the parsed columns can be rebuilt if Garmin changes a field.

CREATE TABLE IF NOT EXISTS activities (
  activity_id        INTEGER PRIMARY KEY,
  activity_name      TEXT,
  activity_type      TEXT,
  start_time_local   TEXT,
  start_time_gmt     TEXT,
  distance_m         REAL,
  duration_s         REAL,
  moving_duration_s  REAL,
  elevation_gain_m   REAL,
  elevation_loss_m   REAL,
  avg_hr             REAL,
  max_hr             REAL,
  calories           REAL,
  -- Original file (a ZIP holding the FIT file): 'pending' until stored in R2
  -- (stays pending while no R2 bucket is bound), 'stored' once saved,
  -- 'failed' after Garmin refused the download.
  fit_status         TEXT NOT NULL DEFAULT 'pending'
                     CHECK (fit_status IN ('pending', 'stored', 'failed')),
  fit_r2_key         TEXT,
  fit_bytes          INTEGER,
  raw_json           TEXT NOT NULL,
  fetched_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_start ON activities (start_time_local);
CREATE INDEX IF NOT EXISTS idx_activities_fit_status ON activities (fit_status);

CREATE TABLE IF NOT EXISTS sleep_daily (
  calendar_date      TEXT PRIMARY KEY,   -- YYYY-MM-DD
  sleep_start_gmt    TEXT,
  sleep_end_gmt      TEXT,
  total_sleep_s      INTEGER,
  deep_sleep_s       INTEGER,
  light_sleep_s      INTEGER,
  rem_sleep_s        INTEGER,
  awake_s            INTEGER,
  sleep_score        INTEGER,
  raw_json           TEXT NOT NULL,
  fetched_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hrv_daily (
  calendar_date          TEXT PRIMARY KEY,
  weekly_avg_ms          REAL,
  last_night_avg_ms      REAL,
  last_night_5min_high_ms REAL,
  status                 TEXT,
  raw_json               TEXT NOT NULL,
  fetched_at             TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS body_battery_daily (
  calendar_date      TEXT PRIMARY KEY,
  charged            INTEGER,
  drained            INTEGER,
  highest            INTEGER,
  lowest             INTEGER,
  raw_json           TEXT NOT NULL,
  fetched_at         TEXT NOT NULL
);

-- One row per data stream: how far the sync has reached.
CREATE TABLE IF NOT EXISTS sync_state (
  stream             TEXT PRIMARY KEY,   -- 'activities' | 'sleep' | 'hrv' | 'body_battery'
  synced_through     TEXT,               -- last calendar date fully fetched (YYYY-MM-DD)
  updated_at         TEXT NOT NULL
);

-- Audit trail of sync runs (cron or manual).
CREATE TABLE IF NOT EXISTS sync_runs (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger            TEXT NOT NULL,      -- 'cron' | 'manual'
  started_at         TEXT NOT NULL,
  finished_at        TEXT,
  status             TEXT NOT NULL DEFAULT 'running'
                     CHECK (status IN ('running', 'ok', 'partial', 'error')),
  requests_made      INTEGER NOT NULL DEFAULT 0,
  details_json       TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_runs_started ON sync_runs (started_at);
