import { createClient } from "@supabase/supabase-js";
import { selectIdentityDb } from "../../../packages/supabase-shared/src/identity-db.mjs";
import { supabaseServer as online } from "./supabase";

export function getIdentityDb() {
  return selectIdentityDb({ online: () => online, createClient });
}
/**
 * Control-plane data (users, roles, permissions, role_permissions,
 * platform_admins, stores, store_members). Online/Local: the existing
 * service-role Supabase client (unchanged object). Docker: the canonical
 * gp_control identity transport; never Supabase Online, no fallback.
 * Writes outside the identity contract's allowlist are rejected by the gateway.
 */
export const controlPlaneDb = getIdentityDb;
export const identityDb = new Proxy({} as ReturnType<typeof getIdentityDb>, {
  get(_target, prop) {
    const db = getIdentityDb();
    const value = Reflect.get(db, prop);
    return typeof value === "function" ? value.bind(db) : value;
  },
});
