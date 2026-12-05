import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
  asString,
  asUuid,
  badRequest,
  jsonResponse,
  log,
  rateLimit,
  readJson,
  requireMethod,
  unauthorized,
} from "../_shared/http.ts";

// POST /functions/v1/compliance-monitor
//   action: "summary"           -> compliance summary for a lodge (get_compliance_summary)
//   action: "create_inspection" -> council officer records an inspection
//   action: "update_inspection" -> council officer updates inspection notes
//   action: "create_notice"     -> TRA/council officer issues an audit notice
//   action: "levy"              -> calculate municipal levy for a period
//   action: "collect_levy"      -> record a municipal levy collection
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`compliance-monitor:${callerId}`, 30, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = asString(body.action, { maxLength: 40 });
    if (!action) return badRequest("An action is required.");

    if (action === "summary") {
      const lodgeId = asUuid(body.lodgeId);
      if (!lodgeId) return badRequest("Enter the lodge id.");
      const { data, error } = await context.supabase.rpc("get_compliance_summary", {
        p_lodge: lodgeId,
      });
      if (error) {
        log("compliance-monitor", "summary_rejected", { caller: callerId });
        return badRequest("The compliance summary could not be loaded.");
      }
      return jsonResponse(200, { summary: data });
    }

    if (action === "create_inspection") {
      const lodgeId = asUuid(body.lodgeId);
      const notes = asString(body.notes, { maxLength: 4000 });
      if (!lodgeId || !notes || notes.length < 3) return badRequest("Enter the lodge and inspection notes.");
      const { data: inspectionId, error } = await context.supabase.rpc("create_inspection", {
        p_lodge: lodgeId,
        p_notes: notes,
      });
      if (error || !inspectionId) {
        log("compliance-monitor", "create_inspection_rejected", { caller: callerId });
        return badRequest("Only an authorized council officer may record inspections.");
      }
      log("compliance-monitor", "create_inspection_ok", { caller: callerId, lodge: lodgeId });
      return jsonResponse(201, { inspectionId });
    }

    if (action === "update_inspection") {
      const inspectionId = asUuid(body.inspectionId);
      const notes = asString(body.notes, { maxLength: 4000 });
      if (!inspectionId || !notes || notes.length < 3) {
        return badRequest("Enter the inspection id and notes.");
      }
      const { error } = await context.supabase.rpc("update_inspection", {
        p_inspection: inspectionId,
        p_notes: notes,
      });
      if (error) {
        log("compliance-monitor", "update_inspection_rejected", { caller: callerId });
        return badRequest("The inspection could not be updated.");
      }
      return jsonResponse(200, { inspectionId });
    }

    if (action === "create_notice") {
      const lodgeId = asUuid(body.lodgeId);
      const noticeType = asString(body.noticeType, { maxLength: 60 });
      const reference = asString(body.reference, { maxLength: 120 });
      const reasonCode = asString(body.reasonCode, { maxLength: 80 });
      if (!lodgeId || !noticeType || !reference || !reasonCode) {
        return badRequest("Enter the lodge, notice type, reference and reason code.");
      }
      const { data: noticeId, error } = await context.supabase.rpc("create_audit_notice", {
        p_lodge: lodgeId,
        p_notice_type: noticeType,
        p_reference: reference,
        p_reason_code: reasonCode,
      });
      if (error || !noticeId) {
        log("compliance-monitor", "create_notice_rejected", { caller: callerId });
        return badRequest("Only an authorized officer may issue audit notices.");
      }
      log("compliance-monitor", "create_notice_ok", { caller: callerId, lodge: lodgeId });
      return jsonResponse(201, { noticeId });
    }

    if (action === "levy") {
      const lodgeId = asUuid(body.lodgeId);
      const period = asString(body.period, { maxLength: 10 });
      const turnover = typeof body.declaredTurnover === "number" &&
          Number.isInteger(body.declaredTurnover) && body.declaredTurnover >= 0
        ? body.declaredTurnover
        : null;
      if (!lodgeId || !period || turnover === null) {
        return badRequest("Enter the lodge, period and declared turnover.");
      }
      const { data, error } = await context.supabase.rpc("calculate_municipal_levy", {
        p_lodge: lodgeId,
        p_period: period,
        p_turnover: turnover,
      });
      if (error || !data || data.length === 0) {
        log("compliance-monitor", "levy_rejected", { caller: callerId });
        // The levy rate must exist in statutory_rates with a legal source;
        // without a verified rate no assessment is produced.
        return badRequest("No verified statutory levy rate exists for this council yet.");
      }
      return jsonResponse(200, { assessment: data[0] });
    }

    if (action === "collect_levy") {
      const assessmentId = asUuid(body.assessmentId);
      const amount = typeof body.amount === "number" && Number.isInteger(body.amount) &&
          body.amount > 0
        ? body.amount
        : null;
      const reference = asString(body.reference, { maxLength: 120 });
      const requestId = asUuid(body.requestId);
      if (!assessmentId || !amount || !reference || !requestId) {
        return badRequest("Enter the assessment, amount, reference and request id.");
      }
      const { data: collectionId, error } = await context.supabase.rpc("record_levy_collection", {
        p_assessment: assessmentId,
        p_amount: amount,
        p_reference: reference,
        p_request: requestId,
      });
      if (error || !collectionId) {
        log("compliance-monitor", "collect_levy_rejected", { caller: callerId });
        return badRequest("The levy collection could not be recorded.");
      }
      log("compliance-monitor", "collect_levy_ok", { caller: callerId, assessment: assessmentId });
      return jsonResponse(201, { collectionId });
    }

    return badRequest(
      "Unsupported action. Use summary, create_inspection, update_inspection, create_notice, levy or collect_levy.",
    );
  }),
};
