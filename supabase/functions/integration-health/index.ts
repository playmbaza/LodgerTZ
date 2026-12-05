import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
  jsonResponse,
  log,
  rateLimit,
  requireMethod,
  serverError,
  unauthorized,
} from "../_shared/http.ts";

// GET  /functions/v1/integration-health        -> status snapshot (authenticated)
// POST /functions/v1/integration-health        -> trigger a recovery sweep (admin only)
//
// Reports the real state of the external integrations. Every provider starts
// as "Not Configured"; the function reports exactly what the database says and
// never claims an integration is live before credentials exist.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "GET", "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`integration-health:${callerId}`, 60, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const { data: events, error } = await context.supabase
      .from("integration_events")
      .select("provider,status,created_at")
      .order("provider", { ascending: true });
    if (error) return serverError();

    if (request.method === "GET") {
      const integrations = (events ?? []).map((event) => ({
        provider: event.provider,
        status: event.status,
        lastEventAt: event.created_at,
      }));
      log("integration-health", "snapshot", { caller: callerId, count: integrations.length });
      return jsonResponse(200, {
        integrations,
        note:
          "Providers report 'Not Configured' until an administrator registers real credentials. No payment, receipt or government filing is produced while a provider is disabled.",
      });
    }

    // POST: an administrator can request the recovery sweep. The sweep itself
    // is owned by the hourly 'lodgeledger-integration-recovery' cron job which
    // runs as the postgres role; here we verify admin rights, report the
    // current failed-event backlog and confirm the schedule. The routine only
    // re-processes events that already exist; it never invents new ones.
    const { data: isAdmin, error: adminError } = await context.supabase.rpc("assert_admin_mfa");
    if (adminError || isAdmin !== true) {
      log("integration-health", "recovery_rejected", { caller: callerId });
      return unauthorized("An active system administrator is required.");
    }
    const failedBacklog = (events ?? []).filter((event) => event.status === "Failed").length;
    log("integration-health", "recovery_requested", { caller: callerId, failedBacklog });
    return jsonResponse(202, {
      recoveryRequested: true,
      failedBacklog,
      note:
        "Failed integration events are retried hourly by the lodgeledger-integration-recovery scheduled job.",
    });
  }),
};
