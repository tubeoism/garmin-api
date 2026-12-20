/** Calendar-date helpers. All dates are plain `YYYY-MM-DD` strings. */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's calendar date in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

export function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

/** Split [from, to] (inclusive) into consecutive windows of at most `maxDays` days. */
export function dateWindows(from: string, to: string, maxDays: number): Array<{ from: string; to: string }> {
  if (maxDays < 1) throw new Error("maxDays must be >= 1");
  const out: Array<{ from: string; to: string }> = [];
  let start = from;
  while (start <= to) {
    const end = minDate(addDays(start, maxDays - 1), to);
    out.push({ from: start, to: end });
    start = addDays(end, 1);
  }
  return out;
}
