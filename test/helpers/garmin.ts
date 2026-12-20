/** A fake Garmin Personal API for tests: routes requests by path and records them. */
export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  auth: string | null;
}

export type Handler = (call: Call) => Response | Promise<Response>;

export function fakeGarmin(routes: Array<[RegExp, Handler]>) {
  const calls: Call[] = [];
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      auth: headers.get("authorization"),
    };
    calls.push(call);
    for (const [re, handler] of routes) if (re.test(url.pathname)) return handler(call);
    return new Response("not found", { status: 404 });
  };
  return { fetchImpl, calls };
}

export const TOKEN_ROUTE: [RegExp, Handler] = [
  /personal-api-key\/token$/,
  (call) =>
    call.auth === "ApiKey test-key"
      ? new Response("eyJhbGciOiJIUzI1NiJ9.test.token", { headers: { "content-type": "text/plain" } })
      : new Response("bad key", { status: 401 }),
];

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
