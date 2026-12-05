// LodgeLedger TZ user management edge function.
// Authenticated portal endpoint. All privileged operations are delegated to
// SECURITY DEFINER RPCs invoked with the CALLER'S token, so the database
// enforces system-admin MFA, permission grants and audit logging.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { boundedString, isUuid } from "../_shared/validation.ts";

type ManagementRequest = {
  action?: unknown;
  userId?: unknown;
  permissionKey?: unknown;
  status?: unknown;
  reason?: unknown;
};

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("user-management", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "user-management",
      key: clientAddress(request),
      limit: 30,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      logger.warn("Rate limit exceeded");
      return json(request, 429, { error: "Too many requests. Try again shortly." });
    }

    if (request.method === "GET") {
      const { data: profiles, error } = await context.supabase
        .from("profiles")
        .select("user_id,role,account_status,email,full_name,created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        logger.error("Profile listing failed", { detail: error.message });
        return json(request, 503, { error: "Profile listing is temporarily unavailable." });
      }
      return json(request, 200, { profiles: profiles ?? [] });
    }

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    let body: ManagementRequest;
    try {
      body = await request.json();
    } catch {
      return json(request, 400, { error: "Invalid request body." });
    }

    const action = typeof body.action === "string" ? body.action : "";
    const userId = isUuid(body.userId) ? body.userId : null;
    const permissionKey =
      typeof body.permissionKey === "string" ? body.permissionKey.trim() : "";
    const status = typeof body.status === "string" ? body.status.trim() : "";
    const reason = boundedString(body.reason, 3, 500);

    if (!userId || !reason) {
      return json(request, 400, { error: "A target user and audit reason are required." });
    }

    let rpcName: string;
    let rpcArgs: Record<string, unknown>;
    if (action === "grant_permission" || action === "revoke_permission") {
      if (!/^[a-z][a-z0-9_.-]{1,100}$/.test(permissionKey)) {
        return json(request, 400, { error: "Enter a valid permission key." });
      }
      rpcName = action === "grant_permission"
        ? "admin_grant_user_permission"
        : "admin_revoke_user_permission";
      rpcArgs = { p_user_id: userId, p_permission_key: permissionKey, p_reason: reason };
    } else if (action === "set_account_status") {
      if (!["ACTIVE", "SUSPENDED", "DISABLED", "REJECTED"].includes(status)) {
        return json(request, 400, { error: "Enter a valid account status." });
      }
      rpcName = "admin_set_account_status";
      rpcArgs = { p_user_id: userId, p_status: status, p_reason: reason };
    } else {
      return json(request, 400, { error: "Unsupported action." });
    }

    const { error } = await context.supabase.rpc(rpcName, rpcArgs);
    if (error) {
      logger.warn("Management RPC rejected the request", {
        action,
        detail: error.message,
      });
      return json(request, 403, { error: error.message });
    }

    logger.info("Management action completed", { action, target: userId });
    return json(request, 200, { ok: true, action });
  }),
};
