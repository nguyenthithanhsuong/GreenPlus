import { createServerSupabaseFetch } from "../../../packages/supabase-shared/src/server-transport.mjs";
import { assertSupabaseOnlineBackend, selectBackend } from "../../../packages/supabase-shared/src/backend-provider.mjs";
import { createClient } from "@supabase/supabase-js";
import { activePortalContext, activeTenantScope } from "./tenant-store";
import { AppError } from "./errors";
import { portalTenantDb } from "./portal-tenant-db";
import { guardPostgrestRequest } from "./tenant-postgrest.mjs";

function supabaseConfig() {
  assertSupabaseOnlineBackend();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !anonKey || !serviceRoleKey) throw new Error("Missing Supabase configuration");
  return { supabaseUrl, anonKey, serviceRoleKey };
}

export function createAnonSupabaseClient(accessToken?: string) {
  const { supabaseUrl, anonKey } = supabaseConfig();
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

function buildBusinessClient() {
  const {supabaseUrl, serviceRoleKey} = supabaseConfig();
  return createClient(supabaseUrl, serviceRoleKey, {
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
}

let businessClient: ReturnType<typeof buildBusinessClient> | undefined;
export const supabaseServer = new Proxy({} as ReturnType<typeof buildBusinessClient>, {
  get(_target, prop) {
    if (selectBackend() === "docker-multitenant" && prop !== "storage") {
      const ctx = activePortalContext();
      if (!ctx?.sessionToken) throw new AppError("Unauthorized", 401);
      if (!ctx.storeId) throw new AppError("Select an authorized store", 400);
      const client = portalTenantDb(ctx.sessionToken, ctx.storeId);
      const value = Reflect.get(client, prop);
      return typeof value === "function" ? value.bind(client) : value;
    }
    const client = businessClient ??= buildBusinessClient();
    const value = Reflect.get(client, prop);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export function createServiceRoleSupabaseClient() {
  return supabaseServer;
}
