import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
  asString,
  badRequest,
  hmacSha256Hex,
  jsonResponse,
  log,
  notConfigured,
  requireMethod,
  serverError,
  timingSafeEqual,
} from "../_shared/http.ts";

// POST /functions/v1/payment-webhook
// Inbound callback endpoint for mobile money / card gateway confirmations
// (M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, Card, Bank transfer).
//
// SECURITY CONTRACT — this function NEVER fabricates a payment confirmation:
//   1. The gateway must be enabled in the integration_events table
//      (status <> 'Not Configured'). While integrations remain disabled the
//      endpoint answers 501 and records nothing.
//   2. The request must carry an HMAC-SHA256 signature over the raw body,
//      computed with PAYMENT_WEBHOOK_SECRET. Missing/invalid -> 401, and the
//      attempt is logged with the remote IP only.
//   3. Accepted callbacks only mark integration_events status; the actual
//      money records continue to be written by receptionists through the
//      audited record_payment / check_in_with_payment RPCs, which enforce
//      amounts against the booked total. No payment row is ever created here.
export default {
  fetch: withSupabase({ auth: "service" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const secret = Deno.env.get("PAYMENT_WEBHOOK_SECRET");
    if (!secret || secret.length < 32) {
      log("payment-webhook", "rejected_no_secret_configured");
      return serverError("Payment webhook processing is not configured.");
    }

    const provider = asString(new URL(request.url).searchParams.get("provider"), {
      maxLength: 40,
    });
    const supportedProviders = ["mpesa", "airtel", "mixx", "halopesa", "card", "bank"];
    if (!provider || !supportedProviders.includes(provider)) {
      return badRequest("Unknown payment provider.");
    }

    const remoteAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const rawBody = await request.text();
    const signature = request.headers.get("x-lodgeledger-signature") ?? "";
    const expected = await hmacSha256Hex(secret, rawBody);
    if (!signature || !timingSafeEqual(signature.toLowerCase(), expected)) {
      log("payment-webhook", "rejected_bad_signature", { provider, remoteAddress });
      return jsonResponse(401, { error: "Invalid webhook signature." });
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody);
      if (!body || typeof body !== "object") throw new Error("not an object");
    } catch {
      return badRequest("Invalid callback payload.");
    }

    const lodgeId = asString(body.lodgeId, { maxLength: 40 });
    const reference = asString(body.reference, { maxLength: 120 });
    if (!lodgeId || !reference) return badRequest("The callback must identify the lodge and reference.");

    // Gateway enablement check: the provider must have been switched away from
    // 'Not Configured' by an administrator with real credentials.
    const { data: events, error: eventsError } = await context.supabaseAdmin
      .from("integration_events")
      .select("id,provider,status")
      .eq("provider", provider)
      .limit(1);
    if (eventsError) {
      log("payment-webhook", "integration_lookup_failed", { provider });
      return serverError();
    }
    const event = events?.[0];
    if (!event || event.status === "Not Configured") {
      log("payment-webhook", "rejected_not_configured", { provider });
      return notConfigured(provider);
    }

    // Record that a signed callback arrived for observability. No payment,
    // receipt or return is created from a webhook; reconciliation stays with
    // the audited financial RPCs.
    const { error: updateError } = await context.supabaseAdmin
      .from("integration_events")
      .update({ status: event.status, created_at: new Date().toISOString() })
      .eq("id", event.id);
    if (updateError) {
      log("payment-webhook", "integration_update_failed", { provider });
      return serverError();
    }

    log("payment-webhook", "callback_accepted", { provider, lodge: lodgeId, reference });
    return jsonResponse(202, { received: true, provider, reference });
  }),
};
