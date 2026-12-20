import { at, listFrom } from "./parse";

export interface PayloadItem {
  key: string;
  calendarDate: string | null;
  raw: unknown;
}

/** A calendar date from a string (YYYY-MM-DD...) or an epoch-millisecond number. */
export function dateValue(v: unknown): string | null {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  if (typeof v === "number" && v > 1e11 && v < 1e14) return new Date(v).toISOString().slice(0, 10);
  return null;
}

const DATE_FIELDS = ["calendarDate", "summaryDate", "date", "startDate", "measurementDate"];
const ID_FIELDS = ["samplePk", "id", "summaryId", "activityId"];

function firstDate(item: unknown): string | null {
  for (const f of DATE_FIELDS) {
    const d = dateValue(at(item, f));
    if (d) return d;
  }
  return null;
}

function firstId(item: unknown): string | null {
  for (const f of ID_FIELDS) {
    const v = at(item, f);
    if ((typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v)) return String(v);
  }
  return null;
}

/**
 * Split a range response into one item per day (or per id when several share a day).
 * When no item carries a date, the whole response is kept as one item keyed by the window,
 * so nothing Garmin returned is lost.
 */
export function splitRange(body: unknown, from: string, to: string, opts: { byId?: boolean } = {}): PayloadItem[] {
  const list = listFrom(body);
  const items: PayloadItem[] = [];
  for (const item of list) {
    const date = firstDate(item);
    if (!date) continue;
    const id = opts.byId ? firstId(item) : null;
    items.push({ key: id ? `${date}#${id}` : date, calendarDate: date, raw: item });
  }
  if (items.length === 0 && body !== null && body !== undefined && !(Array.isArray(body) && body.length === 0)) {
    return [{ key: `${from}..${to}`, calendarDate: null, raw: body }];
  }
  return items;
}

const BATCH = 50;

export async function upsertPayloads(db: D1Database, source: string, items: PayloadItem[], fetchedAt: string): Promise<void> {
  const sql = `INSERT INTO payloads (source, key, calendar_date, raw_json, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (source, key) DO UPDATE SET calendar_date = excluded.calendar_date,
      raw_json = excluded.raw_json, fetched_at = excluded.fetched_at`;
  const stmts = items.map((i) => db.prepare(sql).bind(source, i.key, i.calendarDate, JSON.stringify(i.raw), fetchedAt));
  for (let i = 0; i < stmts.length; i += BATCH) await db.batch(stmts.slice(i, i + BATCH));
}
