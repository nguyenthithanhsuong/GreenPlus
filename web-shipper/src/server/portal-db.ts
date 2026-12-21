import { createClient } from "@supabase/supabase-js";
import { selectBackend } from "../../../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalPortalFetch } from "../../../packages/supabase-shared/src/canonical-client.mjs";
import { canonicalSession } from "../../../packages/supabase-shared/src/canonical-request.mjs";
import { shipperDb } from "./shipper-db";

export function shipperTenantDb(request: Request, storeId: string) {
  if (selectBackend() !== "docker-multitenant") {
    return shipperDb();
  }
  const session = canonicalSession(request, "shipper");
  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  return createClient("http://127.0.0.1:4200", key, {
    global: {
      fetch: createCanonicalPortalFetch({
        session,
        storeId: storeId.toLowerCase(),
        portal: "shipper",
      }),
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
