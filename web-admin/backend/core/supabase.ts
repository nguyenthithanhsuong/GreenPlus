import { createServerSupabaseFetch } from "../../../packages/supabase-shared/src/server-transport.mjs";
import { createClient } from "@supabase/supabase-js";
import { activeTenantScope } from "./tenant-store";
import { guardPostgrestRequest } from "./tenant-postgrest.mjs";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!supabaseUrl) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
}

if (!anonKey) {
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
}

if (!serviceRoleKey) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
}

export function createAnonSupabaseClient(accessToken?: string) {
  return createClient(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: createServerSupabaseFetch(),
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    },
  });
}

export const supabaseServer = createClient(supabaseUrl, serviceRoleKey, {
  global: {
    fetch: (url, init) => {
      const guarded = guardPostgrestRequest(
        String(url),
        init ?? {},
        activeTenantScope(),
      );
      return createServerSupabaseFetch()(guarded.url, guarded.init);
    },
  },
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

export function createServiceRoleSupabaseClient() {
  return supabaseServer;
}
