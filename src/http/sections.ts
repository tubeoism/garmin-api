import { addDays, todayIn } from "../dates";
import { isRun, weekStart } from "./dashboard-data";

/**
 * Data for the dashboard's detail pages. Each builder reads the raw Garmin JSON
 * kept in D1 (parsed columns plus raw_json / payloads) and returns only what the
 * page draws. Missing fields come back as null: devices differ in what they record.
 */

type Json = Record<string, unknown>;

export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}
export function obj(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}
export function round(n: number | null | undefined, digits = 1): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
function parse(raw: string | null): Json {
  if (!raw) return {};
  try {
    return obj(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}
/** Epoch milliseconds that Garmin has already shifted to local time -> "HH:MM". */
function clockFromLocalMs(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString().slice(11, 16);
}

export interface Range {
  from: string;
  to: string;
  days: number;
}
export function rangeFor(timeZone: string, days: number, now = new Date()): Range {
  const to = todayIn(timeZone, now);
  return { from: addDays(to, 1 - days), to, days };
}

// ---------------------------------------------------------------- activities

export interface ActivityItem {
  id: number;
  date: string | null;
  start: string | null;
  type: string | null;
  name: string | null;
  km: number | null;
  durationS: number | null;
  movingS: number | null;
  paceSPerKm: number | null;
  gapSPerKm: number | null;
  avgHr: number | null;
  maxHr: number | null;
  cadence: number | null;
  elevGainM: number | null;
  kcal: number | null;
  vo2max: number | null;
  aerobicTE: number | null;
  anaerobicTE: number | null;
  teLabel: string | null;
  avgPower: number | null;
  normPower: number | null;
  gctMs: number | null;
  vertOscCm: number | null;
  vertRatio: number | null;
  strideCm: number | null;
  tempMin: number | null;
  tempMax: number | null;
  bodyBattery: number | null;
  intensityMin: number | null;
  hrZonesS: number[] | null;
  efficiency: number | null;
}

export interface BestEffort {
  meters: number;
  seconds: number;
  date: string | null;
  activityId: number;
}

export interface ActivitiesSection {
  range: Range;
  activities: ActivityItem[];
  weekly: Array<{ weekStart: string; runKm: number; otherKm: number; hours: number; sessions: number; hrZonesS: number[]; intensityMin: number }>;
  types: Array<{ type: string; count: number; km: number; hours: number }>;
  teLabels: Array<{ label: string; count: number }>;
  best: BestEffort[];
}

/** One activity's numbers from the activity search JSON. */
export function activityItem(id: number, raw: Json): ActivityItem {
  const type = str(obj(raw.activityType)?.typeKey);
  const dist = num(raw.distance);
  const dur = num(raw.duration);
  const moving = num(raw.movingDuration) ?? dur;
  const km = dist === null ? null : dist / 1000;
  const run = isRun(type);
  const speed = num(raw.averageSpeed);
  const gap = num(raw.avgGradeAdjustedSpeed);
  const steps = num(raw.steps);
  const avgHr = num(raw.averageHR);
  const zones = [1, 2, 3, 4, 5].map((z) => num(raw[`hrTimeInZone_${z}`]));
  const mod = num(raw.moderateIntensityMinutes);
  const vig = num(raw.vigorousIntensityMinutes);
  const start = str(raw.startTimeLocal);
  return {
    id,
    date: start ? start.slice(0, 10) : null,
    start,
    type,
    name: str(raw.activityName),
    km: round(km, 2),
    durationS: round(dur, 0),
    movingS: round(moving, 0),
    paceSPerKm: run && km && moving ? round(moving / km, 0) : null,
    gapSPerKm: run && gap && gap > 0 ? round(1000 / gap, 0) : null,
    avgHr: round(avgHr, 0),
    maxHr: round(num(raw.maxHR), 0),
    // Steps over moving minutes: the per-minute cadence fields differ by device and firmware.
    cadence: run && steps && moving ? round(steps / (moving / 60), 0) : null,
    elevGainM: round(num(raw.elevationGain), 0),
    kcal: round(num(raw.calories), 0),
    vo2max: num(raw.vO2MaxValue),
    aerobicTE: round(num(raw.aerobicTrainingEffect), 1),
    anaerobicTE: round(num(raw.anaerobicTrainingEffect), 1),
    teLabel: str(raw.trainingEffectLabel),
    avgPower: round(num(raw.avgPower), 0),
    normPower: round(num(raw.normPower), 0),
    gctMs: round(num(raw.avgGroundContactTime), 0),
    vertOscCm: round(num(raw.avgVerticalOscillation), 1),
    vertRatio: round(num(raw.avgVerticalRatio), 1),
    strideCm: round(num(raw.avgStrideLength), 0),
    tempMin: num(raw.minTemperature),
    tempMax: num(raw.maxTemperature),
    bodyBattery: num(raw.differenceBodyBattery),
    intensityMin: mod === null && vig === null ? null : (mod ?? 0) + 2 * (vig ?? 0),
    hrZonesS: zones.some((z) => z !== null) ? zones.map((z) => round(z, 0) ?? 0) : null,
    // Metres per heartbeat: higher means more distance for the same effort.
    efficiency: run && speed && avgHr ? round((speed * 60) / avgHr, 2) : null,
  };
}

function fastestSplits(raw: Json): Array<{ meters: number; seconds: number }> {
  const out: Array<{ meters: number; seconds: number }> = [];
  for (const [k, v] of Object.entries(raw)) {
    const m = /^fastestSplit_(\d+)$/.exec(k);
    const s = num(v);
    if (m && s && s > 0) out.push({ meters: Number(m[1]), seconds: s });
  }
  return out;
}

export async function buildActivities(db: D1Database, range: Range): Promise<ActivitiesSection> {
  const res = await db
    .prepare(
      `SELECT activity_id, raw_json FROM activities
       WHERE substr(start_time_local, 1, 10) BETWEEN ?1 AND ?2 ORDER BY start_time_local DESC`,
    )
    .bind(range.from, range.to)
    .all<{ activity_id: number; raw_json: string }>();
  const rows = (res.results ?? []).map((r) => ({ id: r.activity_id, raw: parse(r.raw_json) }));
  const activities = rows.map((r) => activityItem(r.id, r.raw));

  const weeks = new Map<string, ActivitiesSection["weekly"][number]>();
  for (let w = weekStart(range.from); w <= range.to; w = addDays(w, 7)) {
    weeks.set(w, { weekStart: w, runKm: 0, otherKm: 0, hours: 0, sessions: 0, hrZonesS: [0, 0, 0, 0, 0], intensityMin: 0 });
  }
  const types = new Map<string, { count: number; km: number; hours: number }>();
  const labels = new Map<string, number>();
  const best = new Map<number, BestEffort>();

  rows.forEach((r, i) => {
    const a = activities[i]!;
    const t = a.type ?? "other";
    const e = types.get(t) ?? { count: 0, km: 0, hours: 0 };
    e.count += 1;
    e.km += a.km ?? 0;
    e.hours += (a.durationS ?? 0) / 3600;
    types.set(t, e);
    if (a.teLabel) labels.set(a.teLabel, (labels.get(a.teLabel) ?? 0) + 1);
    if (a.date) {
      const w = weeks.get(weekStart(a.date));
      if (w) {
        if (isRun(a.type)) w.runKm += a.km ?? 0;
        else w.otherKm += a.km ?? 0;
        w.hours += (a.durationS ?? 0) / 3600;
        w.sessions += 1;
        w.intensityMin += a.intensityMin ?? 0;
        a.hrZonesS?.forEach((s, z) => (w.hrZonesS[z]! += s));
      }
    }
    if (isRun(a.type)) {
      for (const f of fastestSplits(r.raw)) {
        const cur = best.get(f.meters);
        if (!cur || f.seconds < cur.seconds) best.set(f.meters, { meters: f.meters, seconds: round(f.seconds, 0)!, date: a.date, activityId: a.id });
      }
    }
  });

  return {
    range,
    activities,
    weekly: [...weeks.values()].map((w) => ({
      ...w,
      runKm: round(w.runKm, 1)!,
      otherKm: round(w.otherKm, 1)!,
      hours: round(w.hours, 1)!,
      hrZonesS: w.hrZonesS.map((s) => Math.round(s)),
    })),
    types: [...types.entries()]
      .map(([type, v]) => ({ type, count: v.count, km: round(v.km, 1)!, hours: round(v.hours, 1)! }))
      .sort((a, b) => b.count - a.count),
    teLabels: [...labels.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    best: [...best.values()].sort((a, b) => a.meters - b.meters),
  };
}

// ---------------------------------------------------------------- sleep & recovery

export interface Night {
  date: string;
  totalS: number | null;
  deepS: number | null;
  lightS: number | null;
  remS: number | null;
  awakeS: number | null;
  score: number | null;
  quality: string | null;
  bedtime: string | null;
  wake: string | null;
  respAvg: number | null;
  respLow: number | null;
  respHigh: number | null;
  stress: number | null;
  hr: number | null;
  awakeCount: number | null;
  needMin: number | null;
  napS: number | null;
}

export interface RecoverySection {
  range: Range;
  nights: Night[];
  hrv: Array<{ date: string; lastNight: number | null; weeklyAvg: number | null; high5: number | null; status: string | null; balancedLow: number | null; balancedHigh: number | null }>;
  bodyBattery: Array<{ date: string; charged: number | null; drained: number | null; highest: number | null; lowest: number | null }>;
}

export function nightFrom(date: string, raw: Json): Night {
  const scores = obj(raw.sleepScores);
  const overall = obj(scores?.overall);
  const need = obj(raw.sleepNeed);
  return {
    date,
    totalS: num(raw.sleepTimeSeconds),
    deepS: num(raw.deepSleepSeconds),
    lightS: num(raw.lightSleepSeconds),
    remS: num(raw.remSleepSeconds),
    awakeS: num(raw.awakeSleepSeconds),
    score: num(overall?.value),
    quality: str(overall?.qualifierKey),
    bedtime: clockFromLocalMs(num(raw.sleepStartTimestampLocal)),
    wake: clockFromLocalMs(num(raw.sleepEndTimestampLocal)),
    respAvg: num(raw.averageRespirationValue),
    respLow: num(raw.lowestRespirationValue),
    respHigh: num(raw.highestRespirationValue),
    stress: num(raw.avgSleepStress),
    hr: num(raw.avgHeartRate),
    awakeCount: num(raw.awakeCount),
    needMin: num(need?.actual),
    napS: num(raw.napTimeSeconds),
  };
}

export async function buildRecovery(db: D1Database, range: Range): Promise<RecoverySection> {
  const [sleep, hrv, bb] = await Promise.all([
    db.prepare("SELECT calendar_date, raw_json FROM sleep_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date")
      .bind(range.from, range.to).all<{ calendar_date: string; raw_json: string }>(),
    db.prepare(
      `SELECT calendar_date, last_night_avg_ms, weekly_avg_ms, last_night_5min_high_ms, status, raw_json
       FROM hrv_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date`,
    ).bind(range.from, range.to).all<{
      calendar_date: string; last_night_avg_ms: number | null; weekly_avg_ms: number | null;
      last_night_5min_high_ms: number | null; status: string | null; raw_json: string;
    }>(),
    db.prepare("SELECT calendar_date, charged, drained, highest, lowest FROM body_battery_daily WHERE calendar_date BETWEEN ?1 AND ?2 ORDER BY calendar_date")
      .bind(range.from, range.to).all<{ calendar_date: string; charged: number | null; drained: number | null; highest: number | null; lowest: number | null }>(),
  ]);
  return {
    range,
    nights: (sleep.results ?? []).map((r) => nightFrom(r.calendar_date, parse(r.raw_json))),
    hrv: (hrv.results ?? []).map((r) => {
      const base = obj(parse(r.raw_json).baseline);
      return {
        date: r.calendar_date,
        lastNight: r.last_night_avg_ms,
        weeklyAvg: r.weekly_avg_ms,
        high5: r.last_night_5min_high_ms,
        status: r.status,
        balancedLow: num(base?.balancedLow),
        balancedHigh: num(base?.balancedUpper),
      };
    }),
    bodyBattery: (bb.results ?? []).map((r) => ({ date: r.calendar_date, charged: r.charged, drained: r.drained, highest: r.highest, lowest: r.lowest })),
  };
}

// ---------------------------------------------------------------- daily health

export interface DayItem {
  date: string;
  steps: number | null;
  stepGoal: number | null;
  distanceKm: number | null;
  floors: number | null;
  kcalActive: number | null;
  kcalResting: number | null;
  kcalTotal: number | null;
  restingHr: number | null;
  hrMin: number | null;
  hrMax: number | null;
  intensityModerate: number | null;
  intensityVigorous: number | null;
  stressAvg: number | null;
  stressMax: number | null;
  /** Minutes in rest / low / medium / high stress. */
  stressMin: [number, number, number, number] | null;
  respAvg: number | null;
  respMin: number | null;
  respMax: number | null;
  bbMax: number | null;
  bbMin: number | null;
  hydrationMl: number | null;
  hydrationGoalMl: number | null;
  spo2Avg: number | null;
  spo2Low: number | null;
  spo2Sleep: number | null;
}

export interface DailySection {
  range: Range;
  days: DayItem[];
  weeklyIntensity: Array<{ weekStart: string; moderate: number; vigorous: number; total: number }>;
  intensityGoal: number | null;
}

/** Garmin writes -1 (and sometimes -2) for "no reading" in stress and similar fields. */
function reading(v: unknown): number | null {
  const n = num(v);
  return n === null || n < 0 ? null : n;
}
function minutes(ms: unknown): number {
  const n = num(ms);
  return n === null || n < 0 ? 0 : Math.round(n / 60000);
}

export function dayFrom(date: string, raw: Json, spo2: Json | null): DayItem {
  const move = obj(raw.movement);
  const steps = obj(move?.steps);
  const floors = obj(move?.floorsAscended);
  const cal = obj(raw.calories);
  const hr = obj(raw.heartRate);
  const im = obj(raw.intensityMinutes);
  const st = obj(raw.stress);
  const resp = obj(raw.respiration);
  const bb = obj(raw.bodyBattery);
  const hyd = obj(raw.hydration);
  const stressMin: [number, number, number, number] | null = st && num(st.totalDurationInMillis)
    ? [minutes(st.restDurationInMillis), minutes(st.lowStressDurationInMillis), minutes(st.mediumStressDurationInMillis), minutes(st.highStressDurationInMillis)]
    : null;
  const dist = num(steps?.distanceInMeters);
  return {
    date,
    steps: num(steps?.value),
    stepGoal: num(steps?.goal),
    distanceKm: dist === null ? null : round(dist / 1000, 2),
    floors: num(floors?.value),
    kcalActive: num(cal?.burnedActive),
    kcalResting: num(cal?.burnedResting),
    kcalTotal: num(cal?.burnedTotal),
    restingHr: num(hr?.restingValue),
    hrMin: num(hr?.minValue),
    hrMax: num(hr?.maxValue),
    intensityModerate: num(im?.moderate),
    intensityVigorous: num(im?.vigorous),
    stressAvg: reading(st?.avgLevel),
    stressMax: reading(st?.maxLevel),
    stressMin: stressMin && stressMin.some((m) => m > 0) ? stressMin : null,
    respAvg: reading(resp?.avgValue),
    respMin: reading(resp?.minValue),
    respMax: reading(resp?.maxValue),
    bbMax: num(bb?.maxValue),
    bbMin: num(bb?.minValue),
    hydrationMl: num(hyd?.consumedInFractionalMl),
    hydrationGoalMl: num(hyd?.goalInFractionalMl) ?? num(hyd?.goalInMl),
    spo2Avg: reading(spo2?.averageSpO2),
    spo2Low: reading(spo2?.lowestSpO2),
    spo2Sleep: reading(spo2?.avgSleepSpO2),
  };
}

export async function buildDaily(db: D1Database, range: Range): Promise<DailySection> {
  const [daily, spo2] = await Promise.all([payloadRows(db, "daily_summary", range), payloadRows(db, "spo2", range)]);
  const spo2By = new Map(spo2.filter((r) => r.date).map((r) => [r.date!, r.raw]));
  const days = daily.filter((r) => r.date && r.key === r.date).map((r) => dayFrom(r.date!, r.raw, spo2By.get(r.date!) ?? null));
  const weeks = new Map<string, { weekStart: string; moderate: number; vigorous: number; total: number }>();
  for (let w = weekStart(range.from); w <= range.to; w = addDays(w, 7)) weeks.set(w, { weekStart: w, moderate: 0, vigorous: 0, total: 0 });
  for (const d of days) {
    const w = weeks.get(weekStart(d.date));
    if (!w) continue;
    w.moderate += d.intensityModerate ?? 0;
    w.vigorous += d.intensityVigorous ?? 0;
    w.total = w.moderate + 2 * w.vigorous;
  }
  const lastGoal = [...daily].reverse().map((r) => num(obj(r.raw.intensityMinutes)?.goal)).find((g) => g !== null) ?? null;
  return { range, days, weeklyIntensity: [...weeks.values()], intensityGoal: lastGoal };
}

// ---------------------------------------------------------------- body

export interface BodySection {
  range: Range;
  weights: Array<{ date: string; kg: number | null; bmi: number | null; bodyFatPct: number | null; muscleKg: number | null; bodyWaterPct: number | null; boneKg: number | null; visceralFat: number | null }>;
  fitnessAge: Array<{ date: string; fitnessAge: number | null; chronologicalAge: number | null; achievable: number | null }>;
  fitnessComponents: Array<{ key: string; value: number | null; target: number | null; potentialAge: number | null }>;
  vo2max: Array<{ date: string; value: number }>;
  zones: Array<{ sport: string; method: string | null; maxHr: number | null; restingHr: number | null; lthr: number | null; floors: Array<number | null> }>;
}

const kg = (grams: unknown) => {
  const g = num(grams);
  return g === null ? null : round(g / 1000, 1);
};

export async function buildBody(db: D1Database, range: Range): Promise<BodySection> {
  const [weights, fitness, zones, vo2] = await Promise.all([
    payloadRows(db, "weight", range),
    payloadRows(db, "fitness_age", range),
    payloadRows(db, "heart_rate_zones", null),
    db.prepare(
      `SELECT substr(start_time_local, 1, 10) AS d, raw_json FROM activities
       WHERE substr(start_time_local, 1, 10) BETWEEN ?1 AND ?2 ORDER BY start_time_local`,
    ).bind(range.from, range.to).all<{ d: string; raw_json: string }>(),
  ]);

  const weightItems: BodySection["weights"] = [];
  for (const w of weights) {
    const list = Array.isArray(w.raw.allWeightMetrics) ? w.raw.allWeightMetrics : [w.raw.latestWeight];
    for (const m of list.map(obj)) {
      if (!m) continue;
      weightItems.push({
        date: str(m.calendarDate) ?? w.date ?? "",
        kg: kg(m.weight),
        bmi: round(num(m.bmi), 1),
        bodyFatPct: round(num(m.bodyFat), 1),
        muscleKg: kg(m.muscleMass),
        bodyWaterPct: round(num(m.bodyWater), 1),
        boneKg: kg(m.boneMass),
        visceralFat: num(m.visceralFat),
      });
    }
  }
  weightItems.sort((a, b) => a.date.localeCompare(b.date));

  const latestFitness = fitness.at(-1)?.raw ?? null;
  const comps = obj(latestFitness?.components) ?? {};

  // One VO2 max per day: the last run of the day carries Garmin's current estimate.
  const vo2ByDay = new Map<string, number>();
  for (const r of vo2.results ?? []) {
    const raw = parse(r.raw_json);
    const v = num(raw.vO2MaxValue);
    if (v !== null && isRun(str(obj(raw.activityType)?.typeKey))) vo2ByDay.set(r.d, v);
  }

  const zoneList = zones.at(-1)?.value;
  return {
    range,
    weights: weightItems,
    fitnessAge: fitness.filter((f) => f.date).map((f) => ({
      date: f.date!,
      fitnessAge: round(num(f.raw.fitnessAge), 1),
      chronologicalAge: num(f.raw.chronologicalAge),
      achievable: round(num(f.raw.achievableFitnessAge), 1),
    })),
    fitnessComponents: Object.entries(comps).map(([key, v]) => {
      const c = obj(v) ?? {};
      return { key, value: num(c.value), target: num(c.targetValue), potentialAge: round(num(c.potentialAge), 1) };
    }),
    vo2max: [...vo2ByDay.entries()].map(([date, value]) => ({ date, value })),
    zones: (Array.isArray(zoneList) ? zoneList : []).map(obj).filter((z): z is Json => z !== null).map((z) => ({
      sport: str(z.sport) ?? "DEFAULT",
      method: str(z.trainingMethod),
      maxHr: num(z.maxHeartRateUsed),
      restingHr: num(z.restingHeartRateUsed),
      lthr: num(z.lactateThresholdHeartRateUsed),
      floors: [1, 2, 3, 4, 5].map((i) => num(z[`zone${i}Floor`])),
    })),
  };
}

// ---------------------------------------------------------------- overview extras

export interface OverviewExtra {
  vo2max: { date: string; value: number } | null;
  steps7d: number | null;
  restingHr: { date: string; value: number } | null;
  stress7d: number | null;
  weight: { date: string; kg: number } | null;
}

/** Headline numbers from the newer sources, for the overview tiles. */
export async function overviewExtra(db: D1Database, range: Range): Promise<OverviewExtra> {
  const weekFrom = addDays(range.to, -6);
  const [daily, weights, vo2] = await Promise.all([
    payloadRows(db, "daily_summary", { from: addDays(range.to, -29), to: range.to, days: 30 }),
    db.prepare("SELECT calendar_date, raw_json FROM payloads WHERE source = 'weight' ORDER BY calendar_date DESC LIMIT 1")
      .first<{ calendar_date: string; raw_json: string }>(),
    db.prepare(
      `SELECT substr(start_time_local, 1, 10) AS d, raw_json FROM activities
       WHERE activity_type LIKE '%run%' ORDER BY start_time_local DESC LIMIT 20`,
    ).all<{ d: string; raw_json: string }>(),
  ]);
  const days = daily.filter((r) => r.date && r.key === r.date).map((r) => dayFrom(r.date!, r.raw, null));
  const week = days.filter((d) => d.date >= weekFrom);
  const mean = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length, 0) : null;
  };
  const rhr = [...days].reverse().find((d) => d.restingHr !== null) ?? null;
  let vo2max: OverviewExtra["vo2max"] = null;
  for (const r of vo2.results ?? []) {
    const v = num(parse(r.raw_json).vO2MaxValue);
    if (v !== null) { vo2max = { date: r.d, value: v }; break; }
  }
  let weight: OverviewExtra["weight"] = null;
  if (weights) {
    const w = parse(weights.raw_json);
    const all = Array.isArray(w.allWeightMetrics) ? w.allWeightMetrics : [];
    const g = num(obj(w.latestWeight)?.weight) ?? num(obj(all.at(-1))?.weight);
    if (g !== null) weight = { date: weights.calendar_date, kg: round(g / 1000, 1)! };
  }
  return {
    vo2max,
    steps7d: mean(week.map((d) => d.steps)),
    restingHr: rhr ? { date: rhr.date, value: rhr.restingHr! } : null,
    stress7d: mean(week.map((d) => d.stressAvg)),
    weight,
  };
}

// ---------------------------------------------------------------- shared

export async function lastSync(db: D1Database): Promise<{ finishedAt: string | null; status: string } | null> {
  const r = await db
    .prepare("SELECT finished_at, status FROM sync_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1")
    .first<{ finished_at: string | null; status: string }>();
  return r ? { finishedAt: r.finished_at, status: r.status } : null;
}

/** Payload rows of one source inside the range, oldest first, parsed. */
/** `raw` is the payload when it is an object; `value` is the payload whatever its shape (some endpoints answer with a list). */
export async function payloadRows(db: D1Database, source: string, range: Range | null): Promise<Array<{ key: string; date: string | null; raw: Json; value: unknown }>> {
  const res = await db
    .prepare(
      `SELECT key, calendar_date, raw_json FROM payloads
       WHERE source = ?1 AND (?2 IS NULL OR calendar_date >= ?2) AND (?3 IS NULL OR calendar_date <= ?3)
       ORDER BY calendar_date, key`,
    )
    .bind(source, range?.from ?? null, range?.to ?? null)
    .all<{ key: string; calendar_date: string | null; raw_json: string }>();
  return (res.results ?? []).map((r) => {
    let value: unknown = null;
    try {
      value = JSON.parse(r.raw_json);
    } catch {
      value = null;
    }
    return { key: r.key, date: r.calendar_date, raw: obj(value) ?? {}, value };
  });
}

type Builder = (db: D1Database, range: Range) => Promise<object>;

/** The detail pages served at /v1/dashboard/{name}. */
export const SECTIONS: Record<string, Builder> = {
  activities: buildActivities,
  recovery: buildRecovery,
  daily: buildDaily,
  body: buildBody,
};
