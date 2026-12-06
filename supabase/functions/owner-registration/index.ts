import "@supabase/functions-js/edge-runtime.d.ts";

// Owner self-registration has been removed. Lodge owner accounts are created by
// an administrator. This endpoint stays deployed only so that old links get a
// clear answer; delete the function once no client calls it.
export default {
  fetch: async (request: Request) => {
    if (request.method !== "POST" && request.method !== "GET") {
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    }
    return Response.json(
      { error: "Owner self-registration is no longer available. Ask an administrator to create your account." },
      { status: 410 },
    );
  },
};
