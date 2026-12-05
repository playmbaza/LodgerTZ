// LodgeLedger TZ notification dispatch edge function.
// Invoked by an authorized scheduler (CRON_SECRET header). No delivery
// channel is fabricated: when no external channel is configured the function
// reports that plainly and marks nothing as sent.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, newRequestId } from "../_shared/log.ts";

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "none" }, async (request, { supabaseAdmin }) => {
    const logger = new Logger("notification-dispatch", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    const cronSecret = Deno.env.get("CRON_SECRET");
    if (!cronSecret || request.headers.get("x-cron-secret") !== cronSecret) {
      logger.warn("Unauthorized dispatch attempt");
      return json(request, 403, { error: "Authorized scheduler credentials are required." });
    }

    const { data: unread, error } = await supabaseAdmin
      .from("notifications")
      .select("id,user_id,title,created_at", { count: "exact", head: true })
      .is("read_at", null);
    if (error) {
      logger.error("Notification count failed", { detail: error.message });
      return json(request, 503, { error: "Notification processing is temporarily unavailable." });
    }

    const webhookUrl = Deno.env.get("NOTIFICATION_WEBHOOK_URL");
    if (!webhookUrl) {
      logger.info("No external notification channel configured");
      return json(request, 200, {
        status: "NO_EXTERNAL_CHANNEL_CONFIGURED",
        pendingInApp: unread ?? 0,
        dispatched: 0,
        message:
          "In-app notifications are delivered through the portal and realtime streams. No email or SMS channel is configured.",
      });
    }

    // A channel is configured: deliver recent unread notifications to the
    // configured webhook and record the outcome for observability.
    const { data: pending, error: pendingError } = await supabaseAdmin
      .from("notifications")
      .select("id,user_id,lodge_id,title,body,created_at")
      .is("read_at", null)
      .gt("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString())
      .order("created_at")
      .limit(200);
    if (pendingError) {
      logger.error("Notification listing failed", { detail: pendingError.message });
      return json(request, 503, { error: "Notification processing is temporarily unavailable." });
    }

    let dispatched = 0;
    let failed = 0;
    for (const notification of pending ?? []) {
      try {
        const response = await fetch(webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(notification),
        });
        if (response.ok) dispatched += 1;
        else failed += 1;
      } catch (dispatchError) {
        failed += 1;
        logger.warn("Dispatch failed", {
          notificationId: notification.id,
          detail: dispatchError instanceof Error ? dispatchError.message : String(dispatchError),
        });
      }
    }

    await supabaseAdmin.from("system_health_events").insert({
      component: "EDGE_FUNCTION",
      component_name: "notification-dispatch",
      status: failed === 0 ? "ok" : "degraded",
      details: { dispatched, failed, checked_at: new Date().toISOString() },
    });

    logger.info("Dispatch pass completed", { dispatched, failed });
    return json(request, 200, { status: "COMPLETED", dispatched, failed });
  }),
};
