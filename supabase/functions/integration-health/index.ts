// LodgeLedger TZ integration health edge function.
// Authenticated users read the integration state visible to them (RLS scoped
// integration events) plus the configuration status of the platform adapters.
// No secret material is ever returned.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { adapterStatuses } from "../_shared/integrations/index.ts";

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("integration-health", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "integration-health",
      key: clientAddress(request),
      limit: 30,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      return json(request, 429, { error: "Too many requests. Try again shortly." });
    }

    if (request.method !== "GET") return json(request, 405, { error: "Method not allowed." });

    const { data: events, error } = await context.supabase
      .from("integration_events")
      .select("provider,status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      logger.error("Integration event listing failed", { detail: error.message });
      return json(request, 503, { error: "Integration health is temporarily unavailable." });
    }

    const latestByProvider = new Map<string, { provider: string; status: string; created_at: string }>();
    for (const event of events ?? []) {
      if (!latestByProvider.has(event.provider)) {
        latestByProvider.set(event.provider, event);
      }
    }

    logger.info("Integration health reported");
    return json(request, 200, {
      adapters: adapterStatuses(),
      latestEvents: Array.from(latestByProvider.values()),
      message:
        "Adapters remain disabled until genuine provider credentials, documentation and authorization are provided.",
    });
  }),
};
