import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import {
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

// POST /functions/v1/receipt-generator
// Generates an INTERNAL payment receipt reference for a recorded payment via
// the audited create_internal_receipt RPC, and optionally returns a short-lived
// signed URL for the receipt document in the private "receipts" bucket.
//
// The receipt is explicitly NOT an official fiscal document (TIN-verified
// EFD/VFD receipts stay disabled until TRA integration credentials exist);
// receipts table rows carry the same disclaimer.
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const methodError = requireMethod(request, "POST");
    if (methodError) return methodError;

    const callerId = context.userClaims?.sub;
    if (!callerId) return unauthorized();

    if (!rateLimit(`receipt-generator:${callerId}`, 60, 60_000)) {
      return jsonResponse(429, { error: "Too many requests. Try again shortly." });
    }

    const body = await readJson(request);
    if (!body) return badRequest("Invalid request body.");

    const paymentId = asUuid(body.paymentId);
    const requestId = asUuid(body.requestId);
    if (!paymentId || !requestId) return badRequest("Enter the payment id and request id.");

    const { data: receiptId, error } = await context.supabase.rpc("create_internal_receipt", {
      p_payment: paymentId,
      p_request: requestId,
    });
    if (error || !receiptId) {
      log("receipt-generator", "receipt_rejected", { caller: callerId, payment: paymentId });
      return forbidden("Only lodge staff may generate a receipt for their own payments.");
    }

    let signedUrl: string | null = null;
    if (body.download === true) {
      // The receipt document lives at receipts/<lodge>/<receipt>.pdf inside the
      // private bucket; row policies already scope who may read it.
      const { data, error: urlError } = await context.supabase.storage
        .from("receipts")
        .createSignedUrl(`${receiptId}.pdf`, 300);
      if (urlError || !data?.signedUrl) {
        log("receipt-generator", "signed_url_unavailable", { receipt: receiptId });
      } else {
        signedUrl = data.signedUrl;
      }
    }

    log("receipt-generator", "receipt_ok", { caller: callerId, payment: paymentId, receipt: receiptId });
    return jsonResponse(201, { receiptId, signedUrl, officialFiscalReceipt: false });
  }),
};
