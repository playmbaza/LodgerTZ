// Shared helpers for LodgeLedger TZ edge functions.
// Every function follows the same rules:
//   * explicit method allow-list          -> 405 otherwise
//   * strict body validation              -> 400 with a safe message
//   * caller identity via withSupabase    -> 401/403 as appropriate
//   * idempotency keys for every mutation
//   * structured JSON logs                (no secrets, no guest PII)
//   * payments/receipts are never fabricated; integrations stay "Not Configured"
//     until real credentials are provided.

export const jsonHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

export const badRequest = (message: string) => jsonResponse(400, { error: message });
export const unauthorized = (message = "Authentication is required.") =>
  jsonResponse(401, { error: message });
export const forbidden = (message = "Authorized access is required.") =>
  jsonResponse(403, { error: message });
export const notFound = (message = "Resource not found.") => jsonResponse(404, { error: message });
export const methodNotAllowed = () => jsonResponse(405, { error: "Method not allowed." });
export const notConfigured = (provider: string) =>
  jsonResponse(501, { error: `${provider} integration is not configured.` });
export const serverError = (message = "The service is temporarily unavailable.") =>
  jsonResponse(503, { error: message });

export function log(context: string, event: string, data: Record<string, unknown> = {}): void {
  // Structured log line: single JSON object per event, no PII, no secrets.
  console.log(JSON.stringify({ context, event, time: new Date().toISOString(), ...data }));
}

export function requireMethod(request: Request, ...methods: string[]): Response | null {
  return methods.includes(request.method) ? null : methodNotAllowed();
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as T) : null;
  } catch {
    return null;
  }
}

export function asString(value: unknown, { maxLength = 0 } = {}): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (maxLength > 0 && trimmed.length > maxLength) return null;
  return trimmed;
}

export function asUuid(value: unknown): string | null {
  const text = asString(value);
  if (!text) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text.toLowerCase()
    : null;
}

export function asPositiveInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 1_000_000_000) {
    return value;
  }
  return null;
}

export function asIsoDate(value: unknown): string | null {
  const text = asString(value, { maxLength: 10 });
  if (!text) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Per-instance in-memory rate limiter. This is a cheap first line of defence
// against accidental retry storms; production abuse protection must also rely
// on the platform's edge rate limits.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

export function cleanupRateBuckets(): void {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}
