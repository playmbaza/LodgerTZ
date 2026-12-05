// LodgeLedger TZ payment webhook edge function.
//
// External providers (M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, GePG)
// cannot authenticate with Supabase JWTs, so this endpoint validates provider
// signatures instead. NO provider is enabled until genuine credentials are
// configured. Unconfigured providers always return 503 "Not Configured" and
// no payment is ever confirmed, duplicated or fabricated by this function.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { boundedString } from "../_shared/validation.ts";
import { adapterStatuses, findAdapter } from "../_shared/integrations/index.ts";

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "none" }, async (request, { supabaseAdmin }) => {
    const logger = new Logger("payment-webhook", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "payment-webhook",
      key: clientAddress(request),
      limit: 60,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      logger.warn("Rate limit exceeded");
      return json(request, 429, { error: "Too many requests." });
    }

    if (request.method === "GET") {
      return json(request, 200, {
        providers: adapterStatuses(),
        message:
          "Integration adapters report their configuration state only. No credentials are exposed.",
      });
    }

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    const provider = boundedString(new URL(request.url).searchParams.get("provider"), 2, 40);
    if (!provider) {
      return json(request, 400, { error: "Specify the provider using ?provider=" });
    }

    const adapter = findAdapter(provider);
    if (!adapter) {
      logger.warn("Unknown provider", { provider });
      return json(request, 404, { error: "Unknown payment provider." });
    }
    if (!adapter.isConfigured()) {
      logger.warn("Provider not configured", { provider });
      return json(request, 503, {
        error: `Provider ${adapter.providerId} is Not Configured. Automated payment posting is disabled.`,
      });
    }

    const rawBody = await request.text();
    if (rawBody.length === 0 || rawBody.length > 64 * 1024) {
      return json(request, 400, { error: "Invalid payload size." });
    }

    const verification = await adapter.verifyWebhook(request, rawBody);
    if (!verification.verified) {
      logger.warn("Webhook signature rejected", { provider, reason: verification.reason });
      return json(request, 401, { error: "Signature verification failed." });
    }

    // Record the verified event for processing. The platform never claims the
    // payment is confirmed by the provider here; downstream reconciliation is
    // a separate, audited workflow.
    const { error } = await supabaseAdmin
      .from("integration_events")
      .insert({ provider: adapter.providerId, status: "Received" });
    if (error) {
      logger.error("Integration event could not be recorded", { detail: error.message });
      return json(request, 503, { error: "The event could not be recorded. It will need to be replayed." });
    }

    logger.info("Verified provider event recorded", { provider });
    return json(request, 202, {
      received: true,
      provider: adapter.providerId,
      message: "Event recorded for reconciliation. No automated posting is enabled.",
    });
  }),
};
