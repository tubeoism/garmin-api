import { TOKEN_PATH } from "./endpoints";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Garmin answered with an HTTP error. */
export class GarminApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly retryAfterSeconds: number | null,
    message?: string,
  ) {
    super(message ?? `Garmin API ${status} on ${path}`);
    this.name = "GarminApiError";
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

/** The run used up its allowance of Garmin calls. */
export class RequestBudgetExceeded extends Error {
  constructor(readonly limit: number) {
    super(`Request budget of ${limit} Garmin calls per run used up`);
    this.name = "RequestBudgetExceeded";
  }
}

export interface GarminClientOptions {
  apiKey: string;
  baseUrl: string;
  maxRequests: number;
  fetchImpl?: FetchLike;
}

/**
 * Minimal client for the Garmin Connect Personal API.
 *
 * Auth: POST the personal API key (`Authorization: ApiKey <key>`) to the token
 * endpoint; the answer is a JWT valid for 24 hours (no refresh token). The token
 * is kept in memory for this run only and never written anywhere.
 */
export class GarminClient {
  private token: string | null = null;
  private used = 0;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly opts: GarminClientOptions) {
    if (!opts.apiKey) throw new Error("GARMIN_PERSONAL_API_KEY is not set");
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  /** Number of HTTP calls made to Garmin so far in this run (token calls included). */
  get requestsMade(): number {
    return this.used;
  }

  get requestsLeft(): number {
    return Math.max(0, this.opts.maxRequests - this.used);
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    if (this.used >= this.opts.maxRequests) throw new RequestBudgetExceeded(this.opts.maxRequests);
    this.used += 1;
    // Never follow redirects: the bearer token must only go to Garmin's host.
    return this.fetchImpl(`${this.opts.baseUrl}${path}`, { ...init, redirect: "manual" });
  }

  async getToken(force = false): Promise<string> {
    if (this.token && !force) return this.token;
    const res = await this.send(TOKEN_PATH, {
      method: "POST",
      headers: { Authorization: `ApiKey ${this.opts.apiKey}`, Accept: "application/json, text/plain" },
    });
    if (!res.ok) throw await toApiError(res, TOKEN_PATH);
    const token = parseTokenBody(await res.text());
    if (!token) throw new GarminApiError(res.status, TOKEN_PATH, null, "Token endpoint returned no token");
    this.token = token;
    return token;
  }

  /** GET with one automatic token refresh on 401. */
  private async authorizedGet(path: string, accept: string): Promise<Response> {
    let token = await this.getToken();
    let res = await this.send(path, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: accept } });
    if (res.status === 401) {
      token = await this.getToken(true);
      res = await this.send(path, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: accept } });
    }
    if (!res.ok) throw await toApiError(res, path);
    return res;
  }

  async getJson<T = unknown>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const full = withQuery(path, query);
    const res = await this.authorizedGet(full, "application/json");
    const text = await res.text();
    return (text.trim() === "" ? null : JSON.parse(text)) as T;
  }

  async getBytes(path: string): Promise<ArrayBuffer> {
    const res = await this.authorizedGet(path, "application/octet-stream, application/zip, */*");
    return res.arrayBuffer();
  }
}

export function withQuery(path: string, query?: Record<string, string | number | undefined>): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) params.set(k, String(v));
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** The token endpoint answers with the JWT as plain text; accept a JSON body too, just in case. */
export function parseTokenBody(body: string): string | null {
  const text = body.trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      for (const key of ["access_token", "accessToken", "token"]) {
        const v = obj[key];
        if (typeof v === "string" && v) return v;
      }
      return null;
    } catch {
      return null;
    }
  }
  return text.replace(/^"|"$/g, "");
}

async function toApiError(res: Response, path: string): Promise<GarminApiError> {
  const header = res.headers.get("Retry-After");
  const retry = header !== null && /^\d+$/.test(header) ? Number(header) : null;
  // Keep the message free of the response body: it can echo request details.
  return new GarminApiError(res.status, path.split("?")[0] ?? path, retry);
}
