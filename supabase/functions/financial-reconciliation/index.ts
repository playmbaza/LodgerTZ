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

// POST /functions/v1/financial-reconciliation
//   action: "reconcile_payments"    -> lodge owner reconciles cash vs booked
//   action: "close_shift"           -> receptionist closes the till (audited RPC)
//   action: "daily_revenue"         -> daily revenue snapshot (calculate_daily_revenue)
//   action: "monthly_revenue"       -> monthly revenue snapshot (calculate_monthly_revenue)
// All authorization is enforced inside the SECURITY DEFINER RPCs; the caller
// only ever sees lodges their profile is scoped to.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`financial-reconciliation:${callerId}`, 30, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = asString(body.action, { maxLength: 40 });
    if (!action) return badRequest("An action is required.");

    if (action === "reconcile_payments") {
      const lodgeId = asUuid(body.lodgeId);
      const from = asString(body.from, { maxLength: 40 });
      const to = asString(body.to, { maxLength: 40 });
      if (!lodgeId || !from || !to) return badRequest("Enter the lodge and period.");
      const { data, error } = await context.supabase.rpc("reconcile_payments", {
        p_lodge: lodgeId,
        p_from: from,
        p_to: to,
      });
      if (error) return serverError();
      log("financial-reconciliation", "reconcile_payments_ok", { caller: callerId });
      return jsonResponse(200, { result: data });
    }

    if (action === "close_shift") {
      const shiftId = asUuid(body.shiftId);
      const countedCash = typeof body.countedCash === "number" && body.countedCash >= 0
        ? Math.round(body.countedCash)
        : null;
      if (!shiftId || countedCash === null) {
        return badRequest("Enter the shift id and the counted cash amount.");
      }
      const { data, error } = await context.supabase.rpc("close_staff_shift", {
        p_shift: shiftId,
        p_counted_cash: countedCash,
      });
      if (error || !data || data.length === 0) {
        log("financial-reconciliation", "close_shift_rejected", { caller: callerId });
        return badRequest("The shift could not be closed. Verify it belongs to you.");
      }
      log("financial-reconciliation", "close_shift_ok", { caller: callerId, shift: shiftId });
      return jsonResponse(200, { shift: data[0] });
    }

    if (action === "daily_revenue") {
      const lodgeId = asUuid(body.lodgeId);
      const date = asIsoDate(body.date);
      if (!lodgeId || !date) return badRequest("Enter the lodge id and date (YYYY-MM-DD).");
      const { data, error } = await context.supabase.rpc("calculate_daily_revenue", {
        p_lodge: lodgeId,
        p_date: date,
      });
      if (error) return serverError();
      return jsonResponse(200, { result: data });
    }

    if (action === "monthly_revenue") {
      const lodgeId = asUuid(body.lodgeId);
      const period = asIsoDate(body.period);
      if (!lodgeId || !period) return badRequest("Enter the lodge id and period (first day of month).");
      const { data, error } = await context.supabase.rpc("calculate_monthly_revenue", {
        p_lodge: lodgeId,
        p_period: period,
      });
      if (error) return serverError();
      return jsonResponse(200, { result: data });
    }

    return badRequest("Unsupported action. Use reconcile_payments, close_shift, daily_revenue or monthly_revenue.");
  }),
};
