// Payment and government integration adapters for LodgeLedger TZ.
//
// Every adapter ships DISABLED. An adapter becomes operational only when the
// operator configures the documented environment variables, supplies genuine
// provider credentials and reviews the provider integration contract. Until
// then all adapters report "Not Configured" and refuse to confirm, fabricate
// or acknowledge any payment, control number or government submission.

export type IntegrationStatus = "NOT_CONFIGURED" | "CONFIGURED";

export type WebhookVerification = {
  verified: boolean;
  reason: string;
  providerReference: string | null;
};

export interface IntegrationAdapter {
  readonly providerId: string;
  readonly displayName: string;
  readonly requiredSecrets: readonly string[];
  isConfigured(): boolean;
  verifyWebhook(request: Request, rawBody: string): Promise<WebhookVerification>;
}

const notConfigured = (providerId: string): WebhookVerification => ({
  verified: false,
  reason: `Provider ${providerId} is not configured. Provide genuine credentials before enabling callbacks.`,
  providerReference: null,
});

const missingSecrets = (secrets: readonly string[]): string[] =>
  secrets.filter((name) => !Deno.env.get(name) || Deno.env.get(name)!.length === 0);

const hmacSha256Hex = async (secret: string, value: string): Promise<string> => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
};

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
};

class HmacAdapter implements IntegrationAdapter {
  constructor(
    readonly providerId: string,
    readonly displayName: string,
    readonly requiredSecrets: readonly string[],
    private readonly signatureHeader: string,
  ) {}

  isConfigured(): boolean {
    return missingSecrets(this.requiredSecrets).length === 0;
  }

  async verifyWebhook(request: Request, rawBody: string): Promise<WebhookVerification> {
    if (!this.isConfigured()) return notConfigured(this.providerId);
    const secret = Deno.env.get(this.requiredSecrets[0])!;
    const provided = request.headers.get(this.signatureHeader) ?? "";
    const expected = await hmacSha256Hex(secret, rawBody);
    if (!provided || !timingSafeEqual(provided.toLowerCase(), expected)) {
      return { verified: false, reason: "Signature verification failed.", providerReference: null };
    }
    return { verified: true, reason: "Signature verified.", providerReference: null };
  }
}

export const mpesaAdapter: IntegrationAdapter = new HmacAdapter(
  "M-Pesa",
  "M-Pesa",
  ["MPESA_WEBHOOK_SECRET"],
  "x-mpesa-signature",
);

export const airtelMoneyAdapter: IntegrationAdapter = new HmacAdapter(
  "Airtel Money",
  "Airtel Money",
  ["AIRTEL_WEBHOOK_SECRET"],
  "x-airtel-signature",
);

export const mixxByYasAdapter: IntegrationAdapter = new HmacAdapter(
  "Mixx by Yas",
  "Mixx by Yas",
  ["MIXX_WEBHOOK_SECRET"],
  "x-mixx-signature",
);

export const haloPesaAdapter: IntegrationAdapter = new HmacAdapter(
  "HaloPesa",
  "HaloPesa",
  ["HALOPESA_WEBHOOK_SECRET"],
  "x-halopesa-signature",
);

// GePG (Government electronic Payment Gateway) issues signed control numbers.
// Callback validation requires the integration agreement and certificate
// material, so the adapter stays disabled until those are configured.
export const gepgAdapter: IntegrationAdapter = new HmacAdapter(
  "GePG",
  "GePG",
  ["GEPG_WEBHOOK_SECRET"],
  "x-gepg-signature",
);

// TRA EFD/VFD fiscal receipting requires certified devices and credentials
// issued by the Tanzania Revenue Authority. No receipt number is ever
// generated or claimed by this adapter.
export const traEfdAdapter: IntegrationAdapter = new HmacAdapter(
  "TRA EFD/VFD",
  "TRA EFD/VFD",
  ["TRA_EFD_API_KEY", "TRA_EFD_API_SECRET"],
  "x-tra-signature",
);

export const adapters: readonly IntegrationAdapter[] = [
  mpesaAdapter,
  airtelMoneyAdapter,
  mixxByYasAdapter,
  haloPesaAdapter,
  gepgAdapter,
  traEfdAdapter,
];

export const findAdapter = (providerId: string): IntegrationAdapter | null =>
  adapters.find((adapter) => adapter.providerId.toLowerCase() === providerId.toLowerCase()) ?? null;

export const adapterStatuses = (): Array<{
  provider: string;
  status: IntegrationStatus;
  missing_secrets: string[];
}> =>
  adapters.map((adapter) => ({
    provider: adapter.providerId,
    status: adapter.isConfigured() ? "CONFIGURED" : "NOT_CONFIGURED",
    missing_secrets: adapter.isConfigured() ? [] : [...adapter.requiredSecrets],
  }));
