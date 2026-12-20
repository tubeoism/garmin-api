import { describe, expect, it } from "vitest";
import { GarminApiError, GarminClient, RequestBudgetExceeded, parseTokenBody } from "../src/garmin/client";
import { TOKEN_ROUTE, fakeGarmin, jsonResponse } from "./helpers/garmin";

const base = "https://personal.connectapi.garmin.com";

describe("GarminClient", () => {
  it("swaps the API key for a token once and sends it as a bearer token", async () => {
    const g = fakeGarmin([TOKEN_ROUTE, [/\/hrv-service\//, () => jsonResponse({ hrvSummaries: [] })]]);
    const client = new GarminClient({ apiKey: "test-key", baseUrl: base, maxRequests: 10, fetchImpl: g.fetchImpl });
    await client.getJson("/hrv-service/hrv/daily/2026-12-01/2026-12-02");
    await client.getJson("/hrv-service/hrv/daily/2026-12-03/2026-12-04");
    expect(g.calls.map((c) => c.method)).toEqual(["POST", "GET", "GET"]);
    expect(g.calls[0]?.auth).toBe("ApiKey test-key");
    expect(g.calls[1]?.auth).toBe("Bearer eyJhbGciOiJIUzI1NiJ9.test.token");
    expect(client.requestsMade).toBe(3);
  });

  it("gets a new token once when Garmin answers 401", async () => {
    let first = true;
    const g = fakeGarmin([
      TOKEN_ROUTE,
      [/\/sleep-service\//, () => {
        if (first) {
          first = false;
          return new Response("expired", { status: 401 });
        }
        return jsonResponse([]);
      }],
    ]);
    const client = new GarminClient({ apiKey: "test-key", baseUrl: base, maxRequests: 10, fetchImpl: g.fetchImpl });
    await expect(client.getJson("/sleep-service/sleep/dailySleepSummariesByDate")).resolves.toEqual([]);
    expect(g.calls.map((c) => c.method)).toEqual(["POST", "GET", "POST", "GET"]);
  });

  it("reports rate limiting with Retry-After", async () => {
    const g = fakeGarmin([TOKEN_ROUTE, [/./, () => new Response("slow down", { status: 429, headers: { "Retry-After": "120" } })]]);
    const client = new GarminClient({ apiKey: "test-key", baseUrl: base, maxRequests: 10, fetchImpl: g.fetchImpl });
    const err = await client.getJson("/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GarminApiError);
    expect((err as GarminApiError).isRateLimited).toBe(true);
    expect((err as GarminApiError).retryAfterSeconds).toBe(120);
  });

  it("stops at the request budget", async () => {
    const g = fakeGarmin([TOKEN_ROUTE, [/./, () => jsonResponse({})]]);
    const client = new GarminClient({ apiKey: "test-key", baseUrl: base, maxRequests: 2, fetchImpl: g.fetchImpl });
    await client.getJson("/a");
    await expect(client.getJson("/b")).rejects.toBeInstanceOf(RequestBudgetExceeded);
  });

  it("keeps the query string out of error paths", async () => {
    const g = fakeGarmin([TOKEN_ROUTE, [/./, () => new Response("boom", { status: 500 })]]);
    const client = new GarminClient({ apiKey: "test-key", baseUrl: base, maxRequests: 5, fetchImpl: g.fetchImpl });
    const err = (await client.getJson("/a", { startDate: "2026-01-01" }).catch((e: unknown) => e)) as GarminApiError;
    expect(err.path).toBe("/a");
  });

  it("refuses to start without a key", () => {
    expect(() => new GarminClient({ apiKey: "", baseUrl: base, maxRequests: 5 })).toThrow(/GARMIN_PERSONAL_API_KEY/);
  });

  it("reads the token from plain text or JSON", () => {
    expect(parseTokenBody("eyJabc.def.ghi\n")).toBe("eyJabc.def.ghi");
    expect(parseTokenBody('{"access_token":"eyJx"}')).toBe("eyJx");
    expect(parseTokenBody("")).toBeNull();
    expect(parseTokenBody("{not json")).toBeNull();
  });
});
