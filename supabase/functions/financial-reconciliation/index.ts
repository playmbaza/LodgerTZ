// LodgeLedger TZ financial reconciliation edge function.
// Authenticated lodge owners request a reconciliation report; the database
// RPC enforces lodge ownership and returns an internal, audited report.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { isIsoTimestamp, isUuid } from "../_shared/validation.ts";

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("financial-reconciliation", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "financial-reconciliation",
      key: clientAddress(request),
      limit: 20,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      return json(request, 429, { error: "Too many requests. Try again shortly." });
    }

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    let body: { lodgeId?: unknown; from?: unknown; to?: unknown };
    try {
      body = await request.json();
    } catch {
      return json(request, 400, { error: "Invalid request body." });
    }

    const lodgeId = isUuid(body.lodgeId) ? body.lodgeId : null;
    const from = isIsoTimestamp(body.from) ? body.from : null;
    const to = isIsoTimestamp(body.to) ? body.to : null;
    if (!lodgeId || !from || !to) {
      return json(request, 400, {
        error: "lodgeId, from and to (ISO timestamps) are required.",
      });
    }

    const { data: report, error } = await context.supabase.rpc("reconcile_payments", {
      p_lodge: lodgeId,
      p_from: from,
      p_to: to,
    });
    if (error) {
      logger.warn("Reconciliation rejected", { detail: error.message });
      return json(request, 403, { error: error.message });
    }

    logger.info("Reconciliation report generated", { lodgeId });
    return json(request, 200, { report });
  }),
};
