/**
 * Turn Garmin JSON into table rows.
 *
 * Garmin documents the Personal API endpoints but not every response field, and
 * says attributes may change. So each parser reads a few known field names,
 * returns null for anything missing, and the full item is always kept in
 * raw_json. If a column comes back empty with real data, fix the field names
 * here and rebuild the column from raw_json.
 */

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Read a dotted path, e.g. "sleepScores.overall.value". */
export function at(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const key of path.split(".")) {
    if (!isObj(cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

export function num(obj: unknown, ...paths: string[]): number | null {
  for (const p of paths) {
    const v = at(obj, p);
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

export function int(obj: unknown, ...paths: string[]): number | null {
  const n = num(obj, ...paths);
  return n === null ? null : Math.round(n);
}

export function str(obj: unknown, ...paths: string[]): string | null {
  for (const p of paths) {
    const v = at(obj, p);
    if (typeof v === "string" && v !== "") return v;
  }
  return null;
}

/** Epoch milliseconds (as Garmin often sends) to an ISO timestamp. */
function isoFromMillis(obj: unknown, ...paths: string[]): string | null {
  const n = num(obj, ...paths);
  if (n === null) return null;
  const d = new Date(n);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Find the list of items in a response that is either an array or an object wrapping one. */
export function listFrom(body: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(body)) return body;
  if (!isObj(body)) return [];
  for (const k of keys) {
    const v = body[k];
    if (Array.isArray(v)) return v;
  }
  const firstArray = Object.values(body).find(Array.isArray);
  return (firstArray as unknown[] | undefined) ?? [];
}

function dateOf(item: unknown, ...paths: string[]): string | null {
  const s = str(item, ...paths);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

export interface ActivityRow {
  activity_id: number;
  activity_name: string | null;
  activity_type: string | null;
  start_time_local: string | null;
  start_time_gmt: string | null;
  distance_m: number | null;
  duration_s: number | null;
  moving_duration_s: number | null;
  elevation_gain_m: number | null;
  elevation_loss_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  raw_json: string;
}

export function parseActivities(body: unknown): ActivityRow[] {
  const rows: ActivityRow[] = [];
  for (const item of listFrom(body, "activityList", "activities")) {
    const id = num(item, "activityId");
    if (id === null || !Number.isSafeInteger(id)) continue;
    rows.push({
      activity_id: id,
      activity_name: str(item, "activityName"),
      activity_type: str(item, "activityType.typeKey", "activityType"),
      start_time_local: str(item, "startTimeLocal"),
      start_time_gmt: str(item, "startTimeGMT", "startTimeGmt"),
      distance_m: num(item, "distance"),
      duration_s: num(item, "duration"),
      moving_duration_s: num(item, "movingDuration"),
      elevation_gain_m: num(item, "elevationGain"),
      elevation_loss_m: num(item, "elevationLoss"),
      avg_hr: num(item, "averageHR", "averageHr"),
      max_hr: num(item, "maxHR", "maxHr"),
      calories: num(item, "calories"),
      raw_json: JSON.stringify(item),
    });
  }
  return rows;
}

export interface SleepRow {
  calendar_date: string;
  sleep_start_gmt: string | null;
  sleep_end_gmt: string | null;
  total_sleep_s: number | null;
  deep_sleep_s: number | null;
  light_sleep_s: number | null;
  rem_sleep_s: number | null;
  awake_s: number | null;
  sleep_score: number | null;
  raw_json: string;
}

export function parseSleep(body: unknown): SleepRow[] {
  const rows: SleepRow[] = [];
  for (const raw of listFrom(body, "dailySleepSummaries", "sleepSummaries", "dailySleepDTOs")) {
    // Some Garmin sleep payloads wrap the summary in dailySleepDTO.
    const item = isObj(raw) && isObj(raw["dailySleepDTO"]) ? raw["dailySleepDTO"] : raw;
    const date = dateOf(item, "calendarDate", "date");
    if (!date) continue;
    rows.push({
      calendar_date: date,
      sleep_start_gmt: isoFromMillis(item, "sleepStartTimestampGMT"),
      sleep_end_gmt: isoFromMillis(item, "sleepEndTimestampGMT"),
      total_sleep_s: int(item, "sleepTimeSeconds", "totalSleepSeconds"),
      deep_sleep_s: int(item, "deepSleepSeconds"),
      light_sleep_s: int(item, "lightSleepSeconds"),
      rem_sleep_s: int(item, "remSleepSeconds"),
      awake_s: int(item, "awakeSleepSeconds", "awakeSeconds"),
      sleep_score: int(item, "sleepScores.overall.value", "overallSleepScore.value", "sleepScore"),
      raw_json: JSON.stringify(raw),
    });
  }
  return rows;
}

export interface HrvRow {
  calendar_date: string;
  weekly_avg_ms: number | null;
  last_night_avg_ms: number | null;
  last_night_5min_high_ms: number | null;
  status: string | null;
  raw_json: string;
}

export function parseHrv(body: unknown): HrvRow[] {
  const rows: HrvRow[] = [];
  for (const raw of listFrom(body, "hrvSummaries", "hrvSummary")) {
    const item = isObj(raw) && isObj(raw["hrvSummary"]) ? raw["hrvSummary"] : raw;
    const date = dateOf(item, "calendarDate", "date");
    if (!date) continue;
    rows.push({
      calendar_date: date,
      weekly_avg_ms: num(item, "weeklyAvg"),
      last_night_avg_ms: num(item, "lastNightAvg"),
      last_night_5min_high_ms: num(item, "lastNight5MinHigh"),
      status: str(item, "status"),
      raw_json: JSON.stringify(raw),
    });
  }
  return rows;
}

export interface BodyBatteryRow {
  calendar_date: string;
  charged: number | null;
  drained: number | null;
  highest: number | null;
  lowest: number | null;
  raw_json: string;
}

/** Highest/lowest level from a [[timestamp, level], ...] series when no summary field exists. */
function extremesFromSeries(item: unknown): { hi: number | null; lo: number | null } {
  const series = at(item, "bodyBatteryValuesArray");
  if (!Array.isArray(series)) return { hi: null, lo: null };
  const levels = series
    .map((p) => (Array.isArray(p) ? p[1] : undefined))
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (levels.length === 0) return { hi: null, lo: null };
  return { hi: Math.max(...levels), lo: Math.min(...levels) };
}

export function parseBodyBattery(body: unknown): BodyBatteryRow[] {
  const rows: BodyBatteryRow[] = [];
  for (const item of listFrom(body, "bodyBatteryReports", "reports")) {
    const date = dateOf(item, "date", "calendarDate");
    if (!date) continue;
    const series = extremesFromSeries(item);
    rows.push({
      calendar_date: date,
      charged: int(item, "charged", "bodyBatteryChargedValue"),
      drained: int(item, "drained", "bodyBatteryDrainedValue"),
      highest: int(item, "highest", "bodyBatteryHighestValue", "maxValue") ?? series.hi,
      lowest: int(item, "lowest", "bodyBatteryLowestValue", "minValue") ?? series.lo,
      raw_json: JSON.stringify(item),
    });
  }
  return rows;
}
