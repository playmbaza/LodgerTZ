// Thin, testable HTTP boundary for receptionist provisioning.
type FinishArgs = {
  p_actor: string; p_lodge: string; p_login: string; p_fingerprint: string;
  p_full_name: string; p_job_title: string; p_employee_number: string;
  p_phone: string; p_id_type: string; p_id_number: string
}
type Dependencies = {
  url: string; secret: string;
  getUser: (token: string) => Promise<string | null>;
  finish: (args: FinishArgs) => Promise<{ data: string | null; errorCode: string | null }>;
  changeEmail?: (actor: string, lodge: string, user: string, email: string) => Promise<{ errorCode: string | null }>;
  authorizeReset?: (actor: string, lodge: string, user: string) => Promise<{ data: string | null; errorCode: string | null }>;
  resetPassword?: (user: string, password: string) => Promise<{ errorCode: string | null }>;
  createUser: (login: string, password: string, fingerprint: string) => Promise<{ errorCode: string | null }>;
}
const allowedOrigins = new Set(["https://lodgeledger-tz.vercel.app", "https://lodgeledger-tz-dmbazzas-projects.vercel.app"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const MAX_BODY = 4096;

function normalizePhone(raw: string) {
  const p = raw.replace(/[\s()-]/g, "");
  if (/^0[67]\d{8}$/.test(p)) return "+255" + p.slice(1);
  if (/^255[67]\d{8}$/.test(p)) return "+" + p;
  return p;
}

export function createReceptionistHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const localDevelopment = /^(http:\/\/(localhost|127\.0\.0\.1|kong)(:\d+)?)(\/|$)/.test(deps.url);
    if (origin && (allowedOrigins.has(origin) || (localDevelopment && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type, x-region, x-supabase-api-version");
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    }
    const reply = (status: number, body: object) => Response.json(body, { status, headers });
    const failure = (status: number, error: string) => reply(status, { error });
    if (origin && !headers.has("Access-Control-Allow-Origin")) return failure(403, "Origin not allowed.");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return failure(405, "Method not allowed.");
    if (!deps.url || !deps.secret) return failure(503, "Account setup is temporarily unavailable.");
    const token = request.headers.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
    if (!token) return failure(401, "Sign in as the lodge owner and try again.");

    try {
      const callerId = await deps.getUser(token);
      if (!callerId || !uuid.test(callerId)) return failure(401, "Your session has expired. Sign in as the lodge owner and try again.");

      if (Number(request.headers.get("content-length")) > MAX_BODY) return failure(413, "Request is too large.");
      let body: unknown;
      try {
        const reader = request.body?.getReader();
        if (!reader) return failure(400, "Enter receptionist details.");
        const decoder = new TextDecoder();
        let size = 0; let raw = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_BODY) { await reader.cancel(); return failure(413, "Request is too large."); }
          raw += decoder.decode(value, { stream: true });
        }
        body = JSON.parse(raw + decoder.decode());
      } catch { return failure(400, "Invalid receptionist details."); }
      if (body && typeof body === "object" && !Array.isArray(body) && (body as Record<string, unknown>).action === "setEmail") {
        const b = body as Record<string, unknown>;
        const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
        if (Object.keys(b).some(k=>!["action","lodgeId","userId","email"].includes(k))
          || typeof b.lodgeId!=="string" || !uuid.test(b.lodgeId) || typeof b.userId!=="string" || !uuid.test(b.userId)
          || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(".invalid")) {
          return failure(400,"Enter a valid receptionist email.");
        }
        if (!deps.changeEmail)return failure(503,"Login email change is temporarily unavailable.");
        const changed=await deps.changeEmail(callerId,b.lodgeId,b.userId,email);
        if(changed.errorCode==="42501")return failure(403,"Only the receptionist’s lodge owner can set login email.");
        if(["23505","email_exists","user_already_exists"].includes(changed.errorCode??""))return failure(409,"This email is already in use.");
        if(changed.errorCode)return failure(503,"Email change was not confirmed. Please try again.");
        return reply(200,{success:true});
      }
      if (body && typeof body === "object" && !Array.isArray(body) && (body as Record<string, unknown>).action === "resetPassword") {
        const b = body as Record<string, unknown>;
        if (Object.keys(b).some(k => !["action","lodgeId","userId","password"].includes(k))
          || typeof b.lodgeId !== "string" || !uuid.test(b.lodgeId)
          || typeof b.userId !== "string" || !uuid.test(b.userId)
          || typeof b.password !== "string" || b.password.length < 8 || encoder.encode(b.password).length > 72) {
          return failure(400, "Enter a password of at least 8 characters.");
        }
        if (!deps.authorizeReset || !deps.resetPassword) return failure(503, "Password reset is temporarily unavailable.");
        const permission = await deps.authorizeReset(callerId, b.lodgeId, b.userId);
        if (permission.errorCode === "42501") return failure(403, "Only the owner of this receptionist’s lodge can change the password.");
        if (permission.errorCode || permission.data !== b.userId) return failure(503, "Password reset is temporarily unavailable.");
        const changed = await deps.resetPassword(permission.data, b.password);
        if (changed.errorCode === "weak_password") return failure(400, "Choose a password that meets the security requirements.");
        if (changed.errorCode) return failure(503, "Password could not be changed. Please try again.");
        return reply(200, { success: true });
      }
      const keys = new Set(["lodgeId","idempotencyKey","fullName","jobTitle","employeeNumber","password","phone","idType","idNumber"]);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !keys.has(k))) {
        return failure(400, "Invalid receptionist operation.");
      }
      const b = body as Record<string, unknown>;
      const field = (k: string) => typeof b[k] === "string" ? (b[k] as string).trim() : "";
      const lodgeId = field("lodgeId"), requestId = field("idempotencyKey"), fullName = field("fullName");
      const jobTitle = field("jobTitle"), employeeNumber = field("employeeNumber");
      const phone = normalizePhone(field("phone")), idType = field("idType"), idNumber = field("idNumber");
      const password = typeof b.password === "string" ? b.password : "";
      if (!uuid.test(lodgeId) || !uuid.test(requestId) || fullName.length < 2 || fullName.length > 120 ||
          !jobTitle || jobTitle.length > 120 || employeeNumber.length > 80 ||
          password.length < 8 || encoder.encode(password).length > 72 ||
          !/^\+[1-9][0-9]{6,14}$/.test(phone) ||
          !["NIDA","Passport","Voter ID","Driving License"].includes(idType) || idNumber.length < 2 || idNumber.length > 100) {
        return failure(400, "Enter valid receptionist details, mobile number, ID and a password of at least 8 characters.");
      }
      const login = `reception-${requestId.replaceAll("-", "").toLowerCase()}@lodgeledger.invalid`;
      // HMAC protects the personal data and password from offline guessing. The
      // metadata holds only the digest, never the actual identification or password.
      const key = await crypto.subtle.importKey("raw", encoder.encode(deps.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify([
        callerId, lodgeId, login, fullName, jobTitle, employeeNumber, phone, idType, idNumber, password
      ])));
      const fingerprint = Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2,"0")).join("");
      const args: FinishArgs = {
        p_actor: callerId, p_lodge: lodgeId, p_login: login, p_fingerprint: fingerprint,
        p_full_name: fullName, p_job_title: jobTitle, p_employee_number: employeeNumber,
        p_phone: phone, p_id_type: idType, p_id_number: idNumber
      };
      const setupFailure = (code?: string | null) => {
        if (code === "42501") return failure(403, "Only an active lodge owner can create access for this lodge.");
        if (code === "23505") return failure(409, "This setup request already has different details. Retry with the original details.");
        if (code === "22023") return failure(400, "Enter valid receptionist details.");
        return failure(503, "Account setup is temporarily unavailable. Retry with the same details.");
      };
      // Preflight the owner/lodge authorization BEFORE creating any Auth user.
      const initial = await deps.finish(args);
      if (initial.errorCode) return setupFailure(initial.errorCode);
      if (initial.data) return reply(200, { login, loginId: initial.data });
      const created = await deps.createUser(login,password,fingerprint);
      const completed = await deps.finish(args);
      if (completed.errorCode) return setupFailure(completed.errorCode);
      if (!completed.data) return created.errorCode === "weak_password" ? failure(400,"Choose a stronger password.") : setupFailure();
      return reply(created.errorCode ? 200 : 201, { login, loginId: completed.data });
    } catch { return failure(503, "Account setup is temporarily unavailable. Retry with the same details."); }
  };
}
