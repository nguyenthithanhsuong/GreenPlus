import { createClient } from "@supabase/supabase-js";
import { selectIdentityDb } from "../../../packages/supabase-shared/src/identity-db.mjs";
import { shipperDb as online } from "./shipper-db";
export function shipperIdentityDb() { return selectIdentityDb({ online, createClient }); }
