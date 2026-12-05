// LodgeLedger TZ monthly report edge function.
// Authenticated lodge owners generate the internal monthly revenue report.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { isMonthStart, isUuid } from "../_shared/validation.ts";

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("monthly-report", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "monthly-report",
      key: clientAddress(request),
      limit: 20,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      return json(request, 429, { error: "Too many requests. Try again shortly." });
    }

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    let body: { lodgeId?: unknown; period?: unknown };
    try {
      body = await request.json();
    } catch {
      return json(request, 400, { error: "Invalid request body." });
    }

    const lodgeId = isUuid(body.lodgeId) ? body.lodgeId : null;
    const period = isMonthStart(body.period) ? body.period : null;
    if (!lodgeId || !period) {
      return json(request, 400, {
        error: "lodgeId and period (first day of the month, YYYY-MM-01) are required.",
      });
    }

    const { data: report, error } = await context.supabase.rpc("calculate_monthly_revenue", {
      p_lodge: lodgeId,
      p_period: period,
    });
    if (error) {
      logger.warn("Monthly report rejected", { detail: error.message });
      return json(request, 403, { error: error.message });
    }

    logger.info("Monthly report generated", { lodgeId, period });
    return json(request, 200, { report });
  }),
};
