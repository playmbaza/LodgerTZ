// LodgeLedger TZ internal receipt generator.
// Authenticated receptionists and owners generate INTERNAL-ONLY receipts for
// recorded payments. These are explicitly not fiscal receipts: official
// receipts can only be produced by certified TRA EFD/VFD devices, which are
// not integrated.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { isUuid } from "../_shared/validation.ts";
import { buildReceiptPdf, type ReceiptLine } from "../_shared/pdf.ts";

type ReceiptRequest = {
  paymentId?: unknown;
  requestId?: unknown;
  format?: unknown;
};

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("receipt-generator", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "receipt-generator",
      key: clientAddress(request),
      limit: 30,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      return Response.json(
        { error: "Too many requests. Try again shortly." },
        { status: 429, headers: corsHeaders(request) },
      );
    }

    if (request.method !== "POST") {
      return Response.json(
        { error: "Method not allowed." },
        { status: 405, headers: corsHeaders(request) },
      );
    }

    let body: ReceiptRequest;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "Invalid request body." },
        { status: 400, headers: corsHeaders(request) },
      );
    }

    const paymentId = isUuid(body.paymentId) ? body.paymentId : null;
    const requestId = isUuid(body.requestId) ? body.requestId : null;
    const format = body.format === "pdf" ? "pdf" : "json";
    if (!paymentId || !requestId) {
      return Response.json(
        { error: "Payment id and request id are required." },
        { status: 400, headers: corsHeaders(request) },
      );
    }

    const { data: receiptId, error: receiptError } = await context.supabase.rpc(
      "create_internal_receipt",
      { p_payment: paymentId, p_request: requestId },
    );
    if (receiptError) {
      logger.warn("Receipt RPC rejected the request", { detail: receiptError.message });
      return Response.json(
        { error: receiptError.message },
        { status: 403, headers: corsHeaders(request) },
      );
    }

    const { data: receipt, error: fetchError } = await context.supabase
      .from("receipts")
      .select("id,receipt_code,created_at,status,payment_id")
      .eq("id", receiptId)
      .single();
    if (fetchError || !receipt) {
      logger.error("Receipt could not be read back", { detail: fetchError?.message });
      return Response.json(
        { error: "The receipt was created but could not be read back." },
        { status: 503, headers: corsHeaders(request) },
      );
    }

    const { data: payment } = await context.supabase
      .from("payments")
      .select("amount,method,received_at,stay_id")
      .eq("id", paymentId)
      .single();

    const { data: stay } = await context.supabase
      .from("stays")
      .select("nights,rate")
      .eq("id", payment?.stay_id ?? "")
      .single();

    const { data: outstanding } = await context.supabase.rpc("calculate_outstanding_balance", {
      p_stay: payment?.stay_id ?? "",
    });

    if (format === "json") {
      logger.info("Internal receipt generated", { receiptId });
      return Response.json(
        {
          receipt: {
            id: receipt.id,
            receiptCode: receipt.receipt_code,
            status: receipt.status,
            createdAt: receipt.created_at,
            paymentId: receipt.payment_id,
            amount: payment?.amount ?? null,
            method: payment?.method ?? null,
            outstandingBalance: outstanding ?? null,
          },
          disclaimer:
            "Internal receipt only. Not a fiscal receipt. Official receipts require certified TRA EFD/VFD devices.",
        },
        { status: 200, headers: corsHeaders(request) },
      );
    }

    const lines: ReceiptLine[] = [
      { text: "LodgeLedger TZ", size: 18, bold: true },
      { text: "INTERNAL RECEIPT - NOT A FISCAL RECEIPT", size: 10, bold: true },
      { text: "" },
      { text: `Receipt code: ${receipt.receipt_code}` },
      { text: `Issued at: ${new Date(receipt.created_at).toISOString()}` },
      { text: `Payment reference: ${receipt.payment_id}` },
      { text: `Amount recorded: TZS ${payment?.amount ?? "-"}` },
      { text: `Method: ${payment?.method ?? "-"}` },
      { text: `Nights: ${stay?.nights ?? "-"}  Rate: TZS ${stay?.rate ?? "-"}` },
      { text: `Outstanding balance: TZS ${outstanding ?? "-"}` },
      { text: "" },
      {
        text:
          "This internal receipt is issued by the lodge for its own records. It is not an official receipt under the electronic fiscal device regulations.",
        size: 9,
      },
    ];
    const pdf = buildReceiptPdf(lines);
    logger.info("Internal receipt PDF generated", { receiptId });
    return new Response(pdf as BodyInit, {
      status: 200,
      headers: {
        ...corsHeaders(request),
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${receipt.receipt_code}.pdf"`,
      },
    });
  }),
};
