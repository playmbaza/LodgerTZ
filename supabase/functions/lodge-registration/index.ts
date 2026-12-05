// LodgeLedger TZ lodge registration edge function.
// Authenticated owners submit a lodge registration application; the database
// RPC enforces email verification, idempotency and duplicate protection.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { Logger, clientAddress, newRequestId } from "../_shared/log.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { boundedString, isUuid, optionalBoundedString } from "../_shared/validation.ts";

type RegistrationRequest = {
  ownerName?: unknown;
  phone?: unknown;
  lodgeName?: unknown;
  region?: unknown;
  district?: unknown;
  council?: unknown;
  ward?: unknown;
  street?: unknown;
  tin?: unknown;
  licenseNo?: unknown;
  requestId?: unknown;
};

const json = (request: Request, status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: corsHeaders(request) });

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    const logger = new Logger("lodge-registration", newRequestId());
    if (request.method === "OPTIONS") return preflight(request);

    const limiter = rateLimit({
      scope: "lodge-registration",
      key: clientAddress(request),
      limit: 10,
      windowMs: 60_000,
    });
    if (!limiter.allowed) {
      logger.warn("Rate limit exceeded");
      return json(request, 429, { error: "Too many requests. Try again shortly." });
    }

    if (request.method !== "POST") return json(request, 405, { error: "Method not allowed." });

    let body: RegistrationRequest;
    try {
      body = await request.json();
    } catch {
      return json(request, 400, { error: "Invalid request body." });
    }

    const ownerName = boundedString(body.ownerName, 2, 120);
    const phone = optionalBoundedString(body.phone, 5, 32);
    const lodgeName = boundedString(body.lodgeName, 2, 200);
    const region = boundedString(body.region, 2, 80);
    const district = boundedString(body.district, 2, 80);
    const council = boundedString(body.council, 2, 80);
    const ward = boundedString(body.ward, 2, 80);
    const street = optionalBoundedString(body.street, 1, 120);
    const tin = boundedString(body.tin, 11, 20);
    const licenseNo = boundedString(body.licenseNo, 3, 60);
    const requestId = isUuid(body.requestId) ? body.requestId : null;

    if (
      !ownerName || !lodgeName || !region || !district || !council || !ward ||
      !tin || !licenseNo || !requestId
    ) {
      return json(request, 400, {
        error: "Owner name, lodge name, location details, TIN, license number and request id are required.",
      });
    }
    if (!/^[0-9]{3}-[0-9]{3}-[0-9]{3}$/.test(tin)) {
      return json(request, 400, { error: "TIN must match the pattern 123-456-789." });
    }

    const { data: applicationId, error } = await context.supabase.rpc("register_lodge", {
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

    if (error) {
      logger.warn("Registration rejected", { detail: error.message });
      return json(request, 400, { error: error.message });
    }

    logger.info("Registration application accepted", { applicationId });
    return json(request, 201, {
      applicationId,
      status: "PENDING_APPROVAL",
      message: "Application submitted. A system administrator will review the business documents.",
    });
  }),
};
