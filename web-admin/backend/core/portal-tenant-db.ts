import { staffCookiePattern } from "../../../packages/supabase-shared/src/staff-surface.mjs";
import { createClient } from "@supabase/supabase-js";
import { createCanonicalPortalFetch } from "../../../packages/supabase-shared/src/canonical-client.mjs";
import { AppError } from "./errors";
import { controlPlaneDb } from "./identity-db";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function extractAdminToken(request: Request): string {
  const cookie = request.headers.get("cookie") ?? "";
  const cookieMatch = cookie.match(staffCookiePattern("auth"));
  if (cookieMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(cookieMatch[1]).trim();
      if (decoded) return decoded;
    } catch {
      return "";
    }
  }
  const authHeader = request.headers.get("authorization") ?? "";
  return authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice("bearer ".length).trim()
    : "";
}

export function extractExplicitStoreId(request: Request): string | null {
  const headerStore = request.headers.get("x-greenplus-store-id");
  const cookie = request.headers.get("cookie") ?? "";
  const cookieMatch = cookie.match(staffCookiePattern("store"));
  const raw = headerStore ?? cookieMatch?.[1] ?? null;
  if (raw === null) return null;
  let value: string;
  try {
    value = decodeURIComponent(raw).trim();
  } catch {
    throw new AppError("Invalid store scope", 400);
  }
  if (!value) return null;
  if (!UUID.test(value)) {
    throw new AppError("Invalid store scope", 400);
  }
  return value.toLowerCase();
}

export async function activeControlStores(): Promise<
  Array<{ store_id: string; name: string; status: string }>
> {
  const { data, error } = await controlPlaneDb()
    .from("stores")
    .select("store_id,name,status")
    .eq("status", "active")
    .order("store_id")
    .limit(50);
  if (error) {
    throw new AppError("Failed to load active stores", 503);
  }
  return (data ?? []) as Array<{ store_id: string; name: string; status: string }>;
}

export function portalTenantDb(sessionToken: string, storeId: string) {
  return createClient("http://127.0.0.1:4200", "greenplus-portal-transport-only", {
    global: {
      fetch: createCanonicalPortalFetch({
        session: sessionToken,
        storeId: storeId.toLowerCase(),
      }),
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
