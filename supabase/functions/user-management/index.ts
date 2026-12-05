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

// POST /functions/v1/user-management
//   action: "set_status" -> activate/suspend a portal account (audited RPC)
//   action: "grant_permission" | "revoke_permission" -> per-user permission grants
// Access: any authenticated caller; every action is re-authorized inside the
// database RPCs (private.is_active_system_admin), so this function only
// validates shape and delegates authorization to the database.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`user-management:${callerId}`, 30, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = asString(body.action, { maxLength: 40 });
    const reason = asString(body.reason, { maxLength: 500 });
    const userId = asUuid(body.userId);
    if (!action) return badRequest("An action is required.");
    if (reason && reason.length < 3) return badRequest("Provide a meaningful audit reason.");

    if (action === "set_status") {
      const status = asString(body.status, { maxLength: 30 });
      const allowed = ["ACTIVE", "SUSPENDED", "DISABLED"];
      if (!userId || !status || !allowed.includes(status)) {
        return badRequest("Enter a user id and one of: ACTIVE, SUSPENDED, DISABLED.");
      }
      const { data, error } = await context.supabase.rpc("admin_set_account_status", {
        p_user_id: userId,
        p_status: status,
        p_reason: reason ?? "",
      });
      if (error) {
        log("user-management", "set_status_rejected", { caller: callerId, status });
        return forbidden("Only an active system administrator may change account status.");
      }
      log("user-management", "set_status_ok", { caller: callerId, target: userId, status });
      return jsonResponse(200, { userId, status, applied: data ?? true });
    }

    if (action === "grant_permission" || action === "revoke_permission") {
      const permissionKey = asString(body.permissionKey, { maxLength: 80 });
      if (!userId || !permissionKey) return badRequest("Enter a user id and permission key.");
      const rpc = action === "grant_permission"
        ? "admin_grant_user_permission"
        : "admin_revoke_user_permission";
      const { error } = await context.supabase.rpc(rpc, {
        p_user_id: userId,
        p_permission_key: permissionKey,
        p_reason: reason ?? "",
      });
      if (error) {
        log("user-management", `${action}_rejected`, { caller: callerId, permissionKey });
        return forbidden("Only an active system administrator may manage permissions.");
      }
      log("user-management", `${action}_ok`, { caller: callerId, target: userId, permissionKey });
      return jsonResponse(200, { userId, permissionKey, action });
    }

    return badRequest("Unsupported action. Use set_status, grant_permission or revoke_permission.");
  }),
};
