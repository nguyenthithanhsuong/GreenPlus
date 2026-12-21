import { createClient } from "@supabase/supabase-js";
import { selectBackend } from "../../../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalPortalFetch } from "../../../packages/supabase-shared/src/canonical-client.mjs";
import { canonicalSession } from "../../../packages/supabase-shared/src/canonical-request.mjs";
import { getSupabaseServer } from "./supabase";

export function clientTenantDb(request: Request, storeId: string) {
  if (selectBackend() !== "docker-multitenant") {
    return getSupabaseServer();
  }
  const session = canonicalSession(request, "client");
  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  return createClient("http://127.0.0.1:4200", key, {
    global: {
      fetch: createCanonicalPortalFetch({
        session,
        storeId: storeId.toLowerCase(),
        portal: "client",
      }),
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function guestTenantDb(storeId: string) {
  if (selectBackend() !== "docker-multitenant") {
    return getSupabaseServer();
  }
  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  return createClient("http://127.0.0.1:4200", key, {
    global: {
      fetch: createCanonicalPortalFetch({
        storeId: storeId.toLowerCase(),
        portal: "guest",
      }),
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
