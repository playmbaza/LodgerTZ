import { createClient } from "@supabase/supabase-js";
import { createReceptionistHandler } from "./handler.ts";

// User JWTs are verified against Supabase Auth (including legacy HS256
// sessions), not inferred from an API key or an unverified JWT claim.
Deno.serve(async (request: Request) => {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const admin = url && serviceKey
    ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  return createReceptionistHandler({
    url: url ?? "",
    secret: serviceKey ?? "",
    getUser: async token => {
      if (!admin) return null;
      const { data, error } = await admin.auth.getUser(token);
      if (error && error.status && error.status >= 500) throw error;
      return error ? null : data.user?.id ?? null;
    },
    finish: async args => {
      if (!admin) throw new Error("Backend unavailable");
      const { data, error } = await admin.rpc("finish_owner_receptionist_account_v3", args);
      return { data: data as string | null, errorCode: error?.code ?? (error ? "unknown" : null) };
    },
    authorizeReset: async (actor, lodge, user) => {
      if (!admin) throw new Error("Backend unavailable");
      const { data, error } = await admin.rpc("authorize_owner_staff_password_reset", {
        p_actor: actor, p_lodge: lodge, p_user: user
      });
      return { data: data as string | null, errorCode: error?.code ?? (error ? "unknown" : null) };
    },
    resetPassword: async (user, password) => {
      if (!admin) throw new Error("Backend unavailable");
      const { error } = await admin.auth.admin.updateUserById(user, { password });
      return { errorCode: error?.code ?? (error ? "unknown" : null) };
    },
    createUser: async (login, password, fingerprint) => {
      if (!admin) throw new Error("Backend unavailable");
      const { error } = await admin.auth.admin.createUser({
        email: login, password, email_confirm: true,
        app_metadata: { owner_receptionist_fingerprint: fingerprint },
      });
      return { errorCode: error?.code ?? (error ? "unknown" : null) };
    }
  })(request);
});
