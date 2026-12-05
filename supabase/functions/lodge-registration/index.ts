import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
  asString,
  asUuid,
  badRequest,
  forbidden,
  jsonResponse,
  log,
  rateLimit,
  readJson,
  requireMethod,
  unauthorized,
} from "../_shared/http.ts";

// POST /functions/v1/lodge-registration
//   action: "register"  -> a lodge owner registers a new lodge (register_lodge RPC)
//   action: "review"    -> a council officer or admin reviews a pending lodge
// Registration validates the license number and TIN against the lodges table
// through the database RPC; the function never fabricates approvals.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`lodge-registration:${callerId}`, 20, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = asString(body.action, { maxLength: 20 }) ?? "register";

    if (action === "register") {
      const ownerName = asString(body.ownerName, { maxLength: 120 });
      const phone = asString(body.phone, { maxLength: 30 });
      const lodgeName = asString(body.lodgeName, { maxLength: 160 });
      const region = asString(body.region, { maxLength: 80 });
      const district = asString(body.district, { maxLength: 80 });
      const council = asString(body.council, { maxLength: 80 });
      const ward = asString(body.ward, { maxLength: 80 });
      const street = asString(body.street, { maxLength: 120 });
      const tin = asString(body.tin, { maxLength: 20 });
      const licenseNo = asString(body.licenseNo, { maxLength: 60 });
      const requestId = asUuid(body.requestId);
      if (
        !ownerName || ownerName.length < 2 || !phone || !lodgeName || lodgeName.length < 2 ||
        !region || !district || !council || !ward || !tin || !licenseNo || !requestId
      ) {
        return badRequest("Enter the complete lodge registration details.");
      }
      if (!/^[0-9]{3}-[0-9]{3}-[0-9]{3}$/.test(tin)) {
        return badRequest("The TIN must match the 000-000-000 format.");
      }
      const { data: lodgeId, error } = await context.supabase.rpc("register_lodge", {
        p_owner_name: ownerName,
        p_phone: phone,
        p_lodge_name: lodgeName,
        p_region: region,
        p_district: district,
        p_council: council,
        p_ward: ward,
        p_street: street,
        p_tin: tin,
        p_license_no: licenseNo,
        p_request: requestId,
      });
      if (error || !lodgeId) {
        log("lodge-registration", "register_rejected", { caller: callerId });
        return badRequest(error?.message?.slice(0, 120) ?? "The lodge could not be registered.");
      }
      log("lodge-registration", "register_ok", { caller: callerId, lodge: lodgeId });
      return jsonResponse(201, { lodgeId });
    }

    if (action === "review") {
      const applicationId = asUuid(body.applicationId);
      const decision = asString(body.decision, { maxLength: 20 });
      const reason = asString(body.reason, { maxLength: 500 });
      if (!applicationId || !["approve", "reject"].includes(decision ?? "")) {
        return badRequest("Enter an application id and a decision of approve or reject.");
      }
      if (!reason || reason.length < 3) return badRequest("Provide a review reason.");
      const { data, error } = await context.supabase.rpc("review_owner_application", {
        p_application_id: applicationId,
        p_decision: decision,
        p_reason: reason,
      });
      if (error || data === null) {
        log("lodge-registration", "review_rejected", { caller: callerId, applicationId });
        return forbidden("Only an authorized reviewer may decide this application.");
      }
      log("lodge-registration", "review_ok", {
        caller: callerId, applicationId, decision: decision ?? "",
      });
      return jsonResponse(200, { applicationId, decision });
    }

    return badRequest("Unsupported action. Use register or review.");
  }),
};
