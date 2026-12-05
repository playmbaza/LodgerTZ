// Shared CORS handling for LodgeLedger TZ edge functions.
// Origins are allow-listed through the ALLOWED_ORIGINS environment variable
// (comma separated). When it is not set, only same-origin dashboard requests
// are acknowledged and credentials are never exposed cross-origin.

export const allowedOrigins = (): string[] =>
  (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

export const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get("origin") ?? "";
  const allowed = allowedOrigins();
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-idempotency-key",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && (allowed.includes(origin) || allowed.includes("*"))) {
    headers["Access-Control-Allow-Origin"] = origin;
    if (allowed.includes(origin)) {
      headers["Access-Control-Allow-Credentials"] = "true";
    }
  }
  return headers;
};

export const preflight = (request: Request): Response =>
  new Response(null, { status: 204, headers: corsHeaders(request) });
