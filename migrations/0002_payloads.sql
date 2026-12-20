-- garmin-api: raw store for every additional Personal API endpoint.
-- One row per item Garmin returns (a day, a weigh-in, an activity), kept as raw JSON.
-- The dashboard reads fields with json_extract(), so a renamed Garmin field is fixed
-- in a query, not by syncing again.

CREATE TABLE IF NOT EXISTS payloads (
  source         TEXT NOT NULL,   -- e.g. 'daily_summary', 'weight', 'sleep_detail', 'activity_detail'
  key            TEXT NOT NULL,   -- calendar date, Garmin id, or 'latest' for snapshots
  calendar_date  TEXT,            -- YYYY-MM-DD when the item belongs to a day
  raw_json       TEXT NOT NULL,
  fetched_at     TEXT NOT NULL,
  PRIMARY KEY (source, key)
);
CREATE INDEX IF NOT EXISTS idx_payloads_source_date ON payloads (source, calendar_date);
