import { createClient } from "@supabase/supabase-js";

// This is a public registration endpoint, not a general admin API.
// The browser never receives the service-role key or chooses a role.
const allowedOrigins = new Set([
  "https://lodgeledger-tz.vercel.app",
  "https://lodgeledger-tz-dmbazzas-projects.vercel.app",
]);
const encoder = new TextEncoder();
const MAX_BODY = 4096;

async function fingerprint(key: CryptoKey, value: string) {
  const hash = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request: Request) => {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const origin = request.headers.get("origin");
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const localDevelopment = !!url && /^(http:\/\/(localhost|127\.0\.0\.1|kong)(:\d+)?)(\/|$)/.test(url);
  if (origin && (allowedOrigins.has(origin) || (localDevelopment && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type, x-region, x-supabase-api-version");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  const reply = (status: number, body: object) => Response.json(body, { status, headers });
  if (origin && !headers.has("Access-Control-Allow-Origin")) return reply(403, { error: "Origin not allowed." });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed." });
  if (!url || !serviceKey) return reply(503, { error: "Registration is temporarily unavailable." });
  if (Number(request.headers.get("content-length")) > MAX_BODY) return reply(413, { error: "Request is too large." });
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply(400, { error: "Enter your email and password." });
    const decoder = new TextDecoder();
    let size = 0;
    let raw = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); return reply(413, { error: "Request is too large." }); }
      raw += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(raw + decoder.decode());
  } catch { return reply(400, { error: "Invalid registration request." }); }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(k => k !== "email" && k !== "password")) {
    return reply(400, { error: "Only email and password are accepted." });
  }
  const input = body as Record<string, unknown>;
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(".invalid")) {
    return reply(400, { error: "Enter a valid email address." });
  }
  if (password.length < 12 || encoder.encode(password).length > 72) {
    return reply(400, { error: "Choose a password of at least 12 characters (up to 72 bytes)." });
  }
  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const key = await crypto.subtle.importKey("raw", encoder.encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    // Gateway-provided network metadata is a best-effort abuse limit, never an identity check.
    const network = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown").slice(0, 100);
    const { data: allowed, error: limitError } = await admin.rpc("consume_owner_registration_limit", {
      p_email_hash: await fingerprint(key, "email:" + email),
      p_network_hash: await fingerprint(key, "network:" + network),
    });
    if (limitError) return reply(503, { error: "Registration is temporarily unavailable. Please try again." });
    if (allowed !== true) return reply(429, { error: "Too many registration attempts. Please try again later." });

    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { lodgeledger_owner_signup: true },
    });
    if (error?.code === "weak_password") return reply(400, { error: "Choose a stronger password." });
    if (error || !data.user) return reply(400, { error: "Could not create the account. If you already registered, sign in or use another email." });
    return reply(201, { ok: true });
  } catch { return reply(503, { error: "Registration is temporarily unavailable. Please try again." }); }
});
