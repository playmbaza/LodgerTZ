import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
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

// POST /functions/v1/notification-dispatch
// Marks portal notifications as read and lets a caller fetch its own
// notification feed with explicit read state. Delivery channels such as email
// or SMS remain disabled until provider credentials are configured; this
// function never claims a message was delivered externally.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`notification-dispatch:${callerId}`, 60, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const action = body.action === "list" ? "list" : "mark_read";

    if (action === "mark_read") {
      const notificationId = asUuid(body.notificationId);
      if (!notificationId) return badRequest("Enter the notification id.");
      const { error } = await context.supabase.rpc("mark_notification_read", {
        p_notification: notificationId,
      });
      if (error) {
        log("notification-dispatch", "mark_read_rejected", { caller: callerId });
        return badRequest("The notification could not be updated.");
      }
      log("notification-dispatch", "mark_read_ok", { caller: callerId, notification: notificationId });
      return jsonResponse(200, { notificationId, read: true });
    }

    const limitRaw = typeof body.limit === "number" && Number.isInteger(body.limit)
      ? Math.min(Math.max(body.limit, 1), 100)
      : 20;
    const { data, error } = await context.supabase
      .from("notifications")
      .select("id,title,body,read_at,created_at")
      .eq("user_id", callerId)
      .order("created_at", { ascending: false })
      .limit(limitRaw);
    if (error) return serverError();
    log("notification-dispatch", "list_ok", { caller: callerId, count: data?.length ?? 0 });
    return jsonResponse(200, { notifications: data ?? [] });
  }),
};
