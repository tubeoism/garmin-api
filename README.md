# garmin-api

A personal Cloudflare Worker that pulls my own Garmin data through the official
[Garmin Connect Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/)
and keeps it in Cloudflare D1, with a small read API on top.

Data synced:

| Stream | Garmin endpoint | D1 table |
|---|---|---|
| Activities | `activitylist-service/activities/search/activities` | `activities` |
| Original activity file (ZIP with the FIT file), optional | `download-service/files/activity/{id}` | R2 bucket, referenced from `activities` |
| Sleep | `sleep-service/sleep/dailySleepSummariesByDate` | `sleep_daily` |
| HRV | `hrv-service/hrv/daily/{from}/{to}` | `hrv_daily` |
| Body Battery | `wellness-service/wellness/bodyBattery/reports/daily` | `body_battery_daily` |

Also stored raw (one row per day, weigh-in or activity in the `payloads` table, read with
`json_extract`): daily summaries (steps, calories, resting heart rate, intensity minutes, stress,
hydration), weigh-ins and body composition, wellness activities, fitness age, SpO2, full nightly
sleep detail, heart-rate zones, profile settings, and the full record of each activity.

Training Readiness is not offered by the Personal API, so it is not synced.

Personal, non-commercial use only, as Garmin's Personal API terms require. This repository holds
code only: no keys, tokens or Garmin data.

## How it works

- The Personal API is pull-only (no webhooks). A Cron Trigger runs the Worker every hour.
- Each run swaps the API key for a 24-hour token, then for each stream resumes from where the last
  run stopped, refetches the last few days (today's numbers keep changing), and moves forward in
  31-day windows.
- Each run makes at most `MAX_GARMIN_REQUESTS_PER_RUN` calls to Garmin (default 40, under the
  Workers Free limit of 50). A long backfill simply continues on the next runs.
- On HTTP 429 the run stops and the next scheduled run carries on.
- Every row keeps Garmin's raw JSON in `raw_json`, so parsed columns can be rebuilt if Garmin
  changes a field name.
- Every run is logged in `sync_runs`.

```
Cron (hourly)   ──> Worker ──> personal.connectapi.garmin.com
                      │
                      ├──> D1  (activities, sleep_daily, hrv_daily, body_battery_daily,
                      │         sync_state, sync_runs)
                      └──> R2  (optional: original activity files)
```

## Setup

See [prerequisites.md](prerequisites.md) first.

```bash
npm install
npx wrangler login

# 1-3 are already done for the owner's account (D1 garmin-api, migration 0001, R2 garmin-api-files).
# On a fresh account:
# 1. Create the database and paste its id into wrangler.jsonc (d1_databases[0].database_id)
npx wrangler d1 create garmin-api

# 2. Create the tables
npm run db:migrate:remote

# 3. Bucket for original activity files (or remove r2_buckets from wrangler.jsonc to skip them)
npx wrangler r2 bucket create garmin-api-files

# 4. Secrets (you are prompted for the value; it never touches the repo)
npx wrangler secret put GARMIN_PERSONAL_API_KEY
npx wrangler secret put ADMIN_TOKEN

# 5. Deploy
npm run deploy
```

To run the first sync without waiting for the cron:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://<your-worker>.workers.dev/sync
```

## Configuration (`vars` in `wrangler.jsonc`)

| Var | Default | Meaning |
|---|---|---|
| `LOCAL_TZ` | `Asia/Ho_Chi_Minh` | Time zone that decides what "today" is |
| `BACKFILL_DAYS` | `90` | How far back the first sync reaches |
| `OVERLAP_DAYS` | `3` | Recent days fetched again on every run |
| `MAX_GARMIN_REQUESTS_PER_RUN` | `40` | Garmin calls allowed per run |
| `MAX_FIT_PER_RUN` | `5` | Activity files downloaded per run |
| `MAX_DETAIL_PER_RUN` | `8` | Full activity records fetched per run |
| `SLEEP_DETAIL_DAYS` | `30` | Nights of full sleep detail kept (one call per night) |
| `SPO2_DAYS` | `30` | Days of SpO2 kept (one call per day) |
| `GARMIN_BASE_URL` | `https://personal.connectapi.garmin.com` | API host |

## Dashboard

Open the Worker's address (`/` or `/dashboard`) in a browser and enter `ADMIN_TOKEN` once; it is
kept in that browser's localStorage ("Đăng xuất" removes it). The page itself holds no data and
loads nothing from other sites (strict Content-Security-Policy with a per-response nonce); it reads
`/v1/dashboard` with the token.

It has five pages, picked from the tabs (the address keeps the page, e.g. `/#recovery`), each for
30 days to 1 year:

| Page | What it shows |
|---|---|
| Tổng quan | Last 7 days (running km, sleep, HRV, Body Battery, VO2 max, steps, resting HR, stress, weight), weekly running, sleep, HRV, Body Battery, recent activities |
| Hoạt động | Weekly volume (running and other sports), time in each heart-rate zone per week, VO2 max, running efficiency (metres per heartbeat), cadence, stride, ground contact, vertical oscillation and ratio, power, time per sport, training-effect labels, best 1 km / 5 km / 10 km, and every activity with its numbers |
| Ngủ và phục hồi | Sleep stages per night, sleep score, bed and wake times, HRV with Garmin's balanced range, Body Battery charged and drained, heart rate, breathing and stress during sleep |
| Hằng ngày | Steps against the goal, resting heart rate, stress level and time in each stress level, weekly intensity minutes against the goal, calories, waking breathing rate; SpO2 and hydration when the watch records them |
| Cơ thể | Weight and body composition, VO2 max, fitness age and what would lower it, the heart-rate zones set in Garmin Connect |

Every chart has a hover tooltip and a table view, and the page follows the system light or dark
theme. The pages read `/v1/dashboard` and `/v1/dashboard/{activities,recovery,daily,body}`.

## Read API

All routes except `/health` and the dashboard page need `Authorization: Bearer <ADMIN_TOKEN>`.
If the optional secret `CLIENT_TOKEN` is set, it is accepted too: it is meant for the desktop client,
so it can be changed without logging the browser out.

| Method | Path | Query |
|---|---|---|
| GET | `/health` | |
| GET | `/`, `/dashboard` | Dashboard page (no data; asks for the token) |
| GET | `/v1/dashboard` | `days` (7-730, default 90): aggregates shown on the overview page |
| GET | `/v1/dashboard/{page}` | `activities`, `recovery`, `daily` or `body`, with `days`: data for that page |
| POST | `/sync` | Runs a sync now and returns its report |
| GET | `/v1/activities` | `from`, `to` (YYYY-MM-DD), `limit` (1-1000, default 100), `include=raw` |
| GET | `/v1/activities/{id}/file` | Original activity file (ZIP), when stored in R2 |
| GET | `/v1/sleep`, `/v1/hrv`, `/v1/body-battery` | `from`, `to`, `limit`, `include=raw` |
| GET | `/v1/payloads` | `source` (required), `from`, `to`, `limit`: raw items of one extra endpoint |
| GET | `/v1/sync/state` | How far each stream has synced |
| GET | `/v1/sync/runs` | Last 20 runs with their reports |
| GET | `/v1/coverage` | Row count and first/last date of every stream |
| POST | `/v1/import` | Items read from a Garmin account export (see below) |
| POST | `/v1/import/purge` | Deletes the rows of chosen streams in a date range; needs a typed confirmation |

## Importing a Garmin data export

The Personal API sync reaches back `BACKFILL_DAYS` (90 days by default). Older history can be loaded
from the account export Garmin emails you (Garmin Connect > Account > Data Management > Export Your
Data). The [desktop client](desktop/README.md) reads that ZIP on your PC and sends it here.

`POST /v1/import` takes up to 500 items (2 MB) per request:

```json
{ "batchId": "…", "mode": "fill",
  "activities": [{ "raw": { … } }], "sleep": [ … ], "hrv": [ … ], "bodyBattery": [ … ],
  "payloads": [{ "source": "daily_summary", "key": "2020-05-02", "calendarDate": "2020-05-02", "raw": { … } }] }
```

Each `raw` is in the same JSON shape the Personal API returns, so the same parsers fill the same
columns and the dashboard reads it unchanged; the original export item is kept under `_export`, and
`_source` is `"garmin-export"`.

- `mode: "fill"` (default): `INSERT … ON CONFLICT DO NOTHING`. Data already on the server, from the
  API, always wins; an import only fills activities and days that are empty.
- `mode: "overwrite"`: the imported item replaces the row with the same key. Rows the request does not
  name stay as they are, and an activity's stored original file stays linked.
- A later API sync of a day inside its window replaces that day again, whatever its origin.
- Payload sources an import may write: `daily_summary`, `weight`, and the export-only
  `export_training_readiness`, `export_race_predictions`, `export_training_history`,
  `export_health_status`, `export_vo2max`.
- Imported activities start with `fit_status = 'pending'`, so the hourly sync downloads their original
  files and full records through the API, a few per run.
- Every request is logged in `payloads` with source `import_log` (`/v1/payloads?source=import_log`).

`POST /v1/import/purge` with `{ "streams": ["sleep", "payloads:daily_summary"], "from": "2020-01-01", "to": "2020-12-31", "dryRun": true }`
returns how many rows each stream holds in that range. Without `dryRun` it deletes them, and only if
`confirm` is exactly `XOA <from> <to>`. Original files in R2 are not deleted.

## Desktop client (Windows)

[`desktop/`](desktop/README.md) holds a Windows app (.NET 10, WPF, Material Design 3, dark theme
first) that shows the same data without the web login and imports Garmin data exports.

## Development

```bash
npm run typecheck
npm test          # unit tests; D1 is simulated with Node's built-in SQLite
npm run dev       # local Worker; add GARMIN_PERSONAL_API_KEY and ADMIN_TOKEN to .dev.vars
                  # trigger the cron locally: curl "http://localhost:8787/__scheduled?cron=17+*/4+*+*+*"
```

The response field names in `src/sync/parse.ts` follow Garmin's reference client and public
write-ups. Check them against the first real `raw_json` values and adjust if a column stays empty.

## License

[MIT](LICENSE) © 2026 Tu Nguyen. Garmin and Garmin Connect are trademarks of Garmin Ltd.;
this project is not affiliated with or endorsed by Garmin.
