import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
  asIsoDate,
  asString,
  asUuid,
  badRequest,
  jsonResponse,
  log,
  rateLimit,
  readJson,
  requireMethod,
  serverError,
  unauthorized,
} from "../_shared/http.ts";

// POST /functions/v1/monthly-report
//   action: "prepare"   -> generate/refresh the monthly summary snapshot for a
//                          lodge and period (prepare_monthly_summaries runs as
//                          a scheduled job; here an owner can refresh their own)
//   action: "submit"    -> submit the internal monthly return (submit_return)
//   action: "review"    -> TRA officer reviews a submitted return (review_return)
//   action: "taxpayer"  -> TRA taxpayer report for a lodge (generate_taxpayer_report)
//   action: "council"   -> council report over a period (generate_council_report)
//
// Statutory figures always come from the database (monthly_lodge_summaries,
// returns, tax_configurations); this function invents no numbers.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`monthly-report:${callerId}`, 30, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = asString(body.action, { maxLength: 20 });
    if (!action) return badRequest("An action is required.");

    if (action === "submit") {
      const lodgeId = asUuid(body.lodgeId);
      const period = asIsoDate(body.period);
      const turnover = typeof body.declaredTurnover === "number" &&
          Number.isInteger(body.declaredTurnover) && body.declaredTurnover >= 0
        ? body.declaredTurnover
        : null;
      if (!lodgeId || !period || turnover === null) {
        return badRequest("Enter the lodge, period (first day of month) and declared turnover.");
      }
      const { data: returnId, error } = await context.supabase.rpc("submit_return", {
        p_lodge: lodgeId,
        p_period: period,
        p_turnover: turnover,
      });
      if (error || !returnId) {
        log("monthly-report", "submit_rejected", { caller: callerId });
        return badRequest("The return could not be submitted. Verify the lodge and period.");
      }
      log("monthly-report", "submit_ok", { caller: callerId, lodge: lodgeId, period });
      return jsonResponse(201, { returnId, status: "submitted_internal" });
    }

    if (action === "review") {
      const returnId = asUuid(body.returnId);
      const decision = asString(body.decision, { maxLength: 20 });
      const notes = asString(body.notes, { maxLength: 2000 });
      if (!returnId || !["approve", "query"].includes(decision ?? "")) {
        return badRequest("Enter the return id and a decision of approve or query.");
      }
      if (!notes || notes.length < 3) return badRequest("Provide review notes.");
      const { error } = await context.supabase.rpc("review_return", {
        p_return: returnId,
        p_decision: decision,
        p_notes: notes,
      });
      if (error) {
        log("monthly-report", "review_rejected", { caller: callerId });
        return badRequest("Only an authorized TRA officer may review returns.");
      }
      log("monthly-report", "review_ok", { caller: callerId, returnId });
      return jsonResponse(200, { returnId, decision });
    }

    if (action === "taxpayer") {
      const lodgeId = asUuid(body.lodgeId);
      const from = asString(body.from, { maxLength: 40 });
      const to = asString(body.to, { maxLength: 40 });
      if (!lodgeId || !from || !to) return badRequest("Enter the lodge and period.");
      const { data, error } = await context.supabase.rpc("generate_taxpayer_report", {
        p_lodge: lodgeId,
        p_from: from,
        p_to: to,
      });
      if (error) {
        log("monthly-report", "taxpayer_rejected", { caller: callerId });
        return badRequest("The taxpayer report could not be generated.");
      }
      return jsonResponse(200, { report: data });
    }

    if (action === "council") {
      const from = asString(body.from, { maxLength: 40 });
      const to = asString(body.to, { maxLength: 40 });
      if (!from || !to) return badRequest("Enter the reporting period.");
      const { data, error } = await context.supabase.rpc("generate_council_report", {
        p_from: from,
        p_to: to,
      });
      if (error) {
        log("monthly-report", "council_rejected", { caller: callerId });
        return badRequest("The council report could not be generated.");
      }
      return jsonResponse(200, { report: data });
    }

    if (action === "prepare") {
      const lodgeId = asUuid(body.lodgeId);
      const period = asIsoDate(body.period);
      if (!lodgeId || !period) return badRequest("Enter the lodge and period.");
      // Refresh the owner's own snapshot: monthly summaries are recomputed by
      // the scheduled job; direct refresh reads the audited tables.
      const { data, error } = await context.supabase
        .from("monthly_lodge_summaries")
        .select("period,rooms,occupied_nights,booked_turnover,collected,refunded,expenses,declared_turnover,generated_at")
        .eq("lodge_id", lodgeId)
        .eq("period", period)
        .maybeSingle();
      if (error) return serverError();
      if (!data) {
        return jsonResponse(200, {
          summary: null,
          note: "The summary for this period is generated by the scheduled job on the 1st of each month.",
        });
      }
      return jsonResponse(200, { summary: data });
    }

    return badRequest("Unsupported action. Use prepare, submit, review, taxpayer or council.");
  }),
};
