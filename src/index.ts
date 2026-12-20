import type { Env } from "./env";
import { handleRequest } from "./http/routes";
import { runSync } from "./sync/runner";

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      console.error("request failed", err instanceof Error ? err.message : err);
      return new Response(JSON.stringify({ error: "internal error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runSync(env, { trigger: "cron" }).then((r) => {
        console.log(JSON.stringify({ event: "sync", runId: r.runId, status: r.status, requests: r.requestsMade, stoppedEarly: r.stoppedEarly }));
      }),
    );
  },
} satisfies ExportedHandler<Env>;
