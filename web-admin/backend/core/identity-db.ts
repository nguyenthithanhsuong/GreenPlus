import { createClient } from "@supabase/supabase-js";
import { selectIdentityDb } from "../../../packages/supabase-shared/src/identity-db.mjs";
import { supabaseServer as online } from "./supabase";

export function getIdentityDb() {
  return selectIdentityDb({ online: () => online, createClient });
}
export const identityDb = new Proxy({} as ReturnType<typeof getIdentityDb>, {
  get(_target, prop) {
    const db = getIdentityDb();
    const value = Reflect.get(db, prop);
    return typeof value === "function" ? value.bind(db) : value;
  },
});
