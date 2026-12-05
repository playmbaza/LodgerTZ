// LodgeLedger TZ compliance monitor edge function.
// Authenticated TRA officers reconcile declared turnover and read internal
// compliance summaries. The database enforces TRA jurisdiction scope.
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
    const logger = new Logger("compliance-monitor", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "compliance-monitor",
      key: clientAddress(request),
      limit: 30,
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
    if (!lodgeId) return json(request, 400, { error: "lodgeId is required." });

    const { data: summary, error: summaryError } = await context.supabase.rpc(
      "get_compliance_summary",
      { p_lodge: lodgeId },
    );
    if (summaryError) {
      logger.warn("Compliance summary rejected", { detail: summaryError.message });
      return json(request, 403, { error: summaryError.message });
    }

    let reconciliation: unknown = null;
    const period = isMonthStart(body.period) ? body.period : null;
    if (period) {
      const { data: reconciliationReport, error: reconciliationError } =
        await context.supabase.rpc("reconcile_declared_turnover", {
          p_lodge: lodgeId,
          p_period: period,
        });
      if (reconciliationError) {
        logger.warn("Turnover reconciliation rejected", { detail: reconciliationError.message });
        return json(request, 403, { error: reconciliationError.message });
      }
      reconciliation = reconciliationReport;
    }

    logger.info("Compliance monitoring completed", { lodgeId, withReconciliation: period !== null });
    return json(request, 200, {
      summary,
      reconciliation,
    });
  }),
};
