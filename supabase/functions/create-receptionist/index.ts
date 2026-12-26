import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

const errorResponse = (status: number, error: string) => Response.json({ error }, { status });
async function requestFingerprint(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    if (request.method !== "POST") return errorResponse(405, "Method not allowed.");
    let body;
    try { body = await request.json(); } catch { return errorResponse(400, "Invalid request body."); }
    if (!body || typeof body !== "object" || body.role || body.mode || body.institutionId || body.officeId) return errorResponse(400, "Only receptionist creation is supported.");
      const callerId = context.userClaims?.sub;
      if (!callerId) return errorResponse(401, "Authentication is required.");
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const lodgeId = typeof body.lodgeId === "string" ? body.lodgeId : "";
      const requestId = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
      const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
      const jobTitle = typeof body.jobTitle === "string" ? body.jobTitle.trim() : "";
      const employeeNumber = typeof body.employeeNumber === "string" ? body.employeeNumber.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!uuid.test(lodgeId) || !uuid.test(requestId) || fullName.length < 2 || fullName.length > 120 ||
          jobTitle.length < 1 || jobTitle.length > 120 || employeeNumber.length > 80 ||
          password.length < 12 || new TextEncoder().encode(password).length > 72) {
        return errorResponse(400, "Enter valid receptionist details and a password of 12 or more characters (up to 72 bytes).");
      }
      const login = `reception-${requestId.replaceAll("-", "").toLowerCase()}@lodgeledger.invalid`;
      const fingerprint = await requestFingerprint(JSON.stringify([callerId, lodgeId, login, fullName, jobTitle, employeeNumber]));
      const finishAccount = () => context.supabaseAdmin.rpc("finish_owner_receptionist_account", {
        p_actor: callerId, p_lodge: lodgeId, p_login: login, p_fingerprint: fingerprint,
        p_full_name: fullName, p_job_title: jobTitle, p_employee_number: employeeNumber,
      });
      const setupFailure = (code?: string) => {
        if (code === "42501") return errorResponse(403, "Only an active lodge owner can create access for this lodge.");
        if (code === "23505") return errorResponse(409, "This login already belongs to another account or setup request.");
        return errorResponse(503, "Account setup is temporarily unavailable. Retry with the same details.");
      };

      const initial = await finishAccount();
      if (initial.error) return setupFailure(initial.error.code);
      if (initial.data) return Response.json({ login });

      const created = await context.supabaseAdmin.auth.admin.createUser({
        email: login, password, email_confirm: true,
        app_metadata: { owner_receptionist_fingerprint: fingerprint },
      });
      const completed = await finishAccount();
      if (completed.error) return setupFailure(completed.error.code);
      if (!completed.data) {
        if (created.error?.code === "weak_password") return errorResponse(400, "Choose a stronger password.");
        return setupFailure();
      }
      return Response.json({ login }, { status: created.error ? 200 : 201 });
  }),
};
