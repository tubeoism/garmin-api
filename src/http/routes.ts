import { readConfig } from "../config";
import { PAGE_HTML } from "../dashboard/page";
import { isIsoDate } from "../dates";
import type { Env } from "../env";
import { buildDashboard } from "./dashboard-data";
import { ImportError, MAX_IMPORT_BYTES, coverage, importBatch, purge } from "./import";
import { SECTIONS, lastSync, overviewExtra, rangeFor } from "./sections";
import { runSync, type RunSyncOptions } from "../sync/runner";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function error(status: number, message: string): Response {
  return json({ error: message }, status);
}

/** The dashboard page holds no data; it calls /v1/dashboard with the admin token. */
function dashboardPage(): Response {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'self'",
    "img-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  return new Response(PAGE_HTML.replaceAll("__NONCE__", nonce), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": csp,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

/** Constant-time comparison of two strings via SHA-256 digests. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Every data route takes ADMIN_TOKEN. CLIENT_TOKEN, when set, is accepted too: it is a separate
 * secret for the desktop client, so it can be changed without touching the browser's token.
 */
async function authorized(req: Request, env: Env): Promise<Response | null> {
  if (!env.ADMIN_TOKEN) return error(503, "ADMIN_TOKEN is not configured");
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const given = match?.[1];
  if (!given) return error(401, "unauthorized");
  const [admin, client] = await Promise.all([
    safeEqual(given, env.ADMIN_TOKEN),
    env.CLIENT_TOKEN ? safeEqual(given, env.CLIENT_TOKEN) : Promise.resolve(false),
  ]);
  if (!admin && !client) return error(401, "unauthorized");
  return null;
}

/** Read a JSON body no larger than `limit` bytes. */
async function readJson(req: Request, limit: number): Promise<unknown> {
  const declared = Number.parseInt(req.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > limit) throw new ImportError(413, `body larger than ${limit} bytes`);
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > limit) throw new ImportError(413, `body larger than ${limit} bytes`);
  try {
    return JSON.parse(text);
  } catch {
    throw new ImportError(400, "body is not valid JSON");
  }
}

interface RangeQuery {
  from: string | null;
  to: string | null;
  limit: number;
  includeRaw: boolean;
}

function readRange(url: URL): RangeQuery | Response {
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (from !== null && !isIsoDate(from)) return error(400, "from must be YYYY-MM-DD");
  if (to !== null && !isIsoDate(to)) return error(400, "to must be YYYY-MM-DD");
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw === null ? 100 : Number.parseInt(limitRaw, 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return error(400, "limit must be 1..1000");
  return { from, to, limit, includeRaw: url.searchParams.get("include") === "raw" };
}

/** Daily tables share the same shape of query. Table and column names are fixed here, never from input. */
const DAILY_TABLES = {
  "/v1/sleep": "sleep_daily",
  "/v1/hrv": "hrv_daily",
  "/v1/body-battery": "body_battery_daily",
} as const;

function stripRaw<T extends Record<string, unknown>>(rows: T[], includeRaw: boolean): unknown[] {
  return rows.map((r) => {
    if (includeRaw) {
      const raw = typeof r["raw_json"] === "string" ? JSON.parse(r["raw_json"] as string) : null;
      const { raw_json: _omit, ...rest } = r;
      return { ...rest, raw };
    }
    const { raw_json: _omit, ...rest } = r;
    return rest;
  });
}

export async function handleRequest(
  req: Request,
  env: Env,
  syncOptions: Partial<RunSyncOptions> = {},
): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/health" && req.method === "GET") return json({ ok: true });
  if ((path === "/" || path === "/dashboard") && req.method === "GET") return dashboardPage();

  const denied = await authorized(req, env);
  if (denied) return denied;

  if (path === "/sync") {
    if (req.method !== "POST") return error(405, "use POST");
    const report = await runSync(env, { ...syncOptions, trigger: "manual" });
    return json(report, report.status === "error" ? 502 : 200);
  }

  if (path === "/v1/import" || path === "/v1/import/purge") {
    if (req.method !== "POST") return error(405, "use POST");
    if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return error(415, "content-type must be application/json");
    }
    try {
      const body = await readJson(req, MAX_IMPORT_BYTES);
      const now = (syncOptions.now ?? new Date()).toISOString();
      return json(path === "/v1/import" ? await importBatch(env.DB, body, now) : await purge(env.DB, body, now));
    } catch (err) {
      if (err instanceof ImportError) return error(err.status, err.message);
      throw err;
    }
  }

  if (req.method !== "GET") return error(405, "method not allowed");

  if (path === "/v1/coverage") return json({ items: await coverage(env.DB) });

  if (path === "/v1/activities") {
    const q = readRange(url);
    if (q instanceof Response) return q;
    const res = await env.DB
      .prepare(
        `SELECT * FROM activities
         WHERE (?1 IS NULL OR substr(start_time_local, 1, 10) >= ?1)
           AND (?2 IS NULL OR substr(start_time_local, 1, 10) <= ?2)
         ORDER BY start_time_local DESC LIMIT ?3`,
      )
      .bind(q.from, q.to, q.limit)
      .all<Record<string, unknown>>();
    return json({ items: stripRaw(res.results ?? [], q.includeRaw) });
  }

  const fitMatch = /^\/v1\/activities\/(\d{1,19})\/file$/.exec(path);
  if (fitMatch) {
    if (!env.FIT_BUCKET) return error(404, "no R2 bucket bound");
    const row = await env.DB
      .prepare("SELECT fit_r2_key FROM activities WHERE activity_id = ?1 AND fit_status = 'stored'")
      .bind(Number(fitMatch[1]))
      .first<{ fit_r2_key: string | null }>();
    if (!row?.fit_r2_key) return error(404, "file not stored");
    const obj = await env.FIT_BUCKET.get(row.fit_r2_key);
    if (!obj) return error(404, "file not found in R2");
    return new Response(obj.body, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="activity-${fitMatch[1]}.zip"`,
        "cache-control": "no-store",
      },
    });
  }

  if (path in DAILY_TABLES) {
    const table = DAILY_TABLES[path as keyof typeof DAILY_TABLES];
    const q = readRange(url);
    if (q instanceof Response) return q;
    const res = await env.DB
      .prepare(
        `SELECT * FROM ${table}
         WHERE (?1 IS NULL OR calendar_date >= ?1) AND (?2 IS NULL OR calendar_date <= ?2)
         ORDER BY calendar_date DESC LIMIT ?3`,
      )
      .bind(q.from, q.to, q.limit)
      .all<Record<string, unknown>>();
    return json({ items: stripRaw(res.results ?? [], q.includeRaw) });
  }

  if (path === "/v1/dashboard" || path.startsWith("/v1/dashboard/")) {
    const raw = url.searchParams.get("days");
    const days = raw === null ? 90 : Number.parseInt(raw, 10);
    if (!Number.isInteger(days) || days < 7 || days > 730) return error(400, "days must be 7..730");
    const timeZone = readConfig(env).timeZone;
    if (path === "/v1/dashboard") {
      const [data, extra] = await Promise.all([
        buildDashboard(env.DB, timeZone, days, syncOptions.now),
        overviewExtra(env.DB, rangeFor(timeZone, days, syncOptions.now)),
      ]);
      return json({ ...data, extra });
    }
    const name = path.slice("/v1/dashboard/".length);
    const build = Object.hasOwn(SECTIONS, name) ? SECTIONS[name] : undefined;
    if (!build) return error(404, "not found");
    const [data, sync] = await Promise.all([build(env.DB, rangeFor(timeZone, days, syncOptions.now)), lastSync(env.DB)]);
    return json({ ...data, lastSync: sync });
  }

  if (path === "/v1/payloads") {
    const source = url.searchParams.get("source") ?? "";
    if (!/^[a-z_]{1,40}$/.test(source)) return error(400, "source is required (e.g. daily_summary, weight, sleep_detail)");
    const q = readRange(url);
    if (q instanceof Response) return q;
    const res = await env.DB
      .prepare(
        `SELECT key, calendar_date, raw_json, fetched_at FROM payloads
         WHERE source = ?1 AND (?2 IS NULL OR calendar_date >= ?2) AND (?3 IS NULL OR calendar_date <= ?3)
         ORDER BY calendar_date DESC, key DESC LIMIT ?4`,
      )
      .bind(source, q.from, q.to, q.limit)
      .all<Record<string, unknown>>();
    return json({ items: stripRaw(res.results ?? [], true) });
  }

  if (path === "/v1/sync/state") {
    const res = await env.DB.prepare("SELECT * FROM sync_state ORDER BY stream").all();
    return json({ items: res.results ?? [] });
  }

  if (path === "/v1/sync/runs") {
    const res = await env.DB
      .prepare("SELECT id, trigger, started_at, finished_at, status, requests_made, details_json FROM sync_runs ORDER BY id DESC LIMIT 20")
      .all<Record<string, unknown>>();
    const items = (res.results ?? []).map(({ details_json, ...rest }) => ({
      ...rest,
      details: typeof details_json === "string" ? JSON.parse(details_json) : null,
    }));
    return json({ items });
  }

  return error(404, "not found");
}
