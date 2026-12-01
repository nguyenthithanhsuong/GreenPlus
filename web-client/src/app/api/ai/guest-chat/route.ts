import { getSupabaseServer } from "../../../../../backend/core/supabase";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { askGuestChat } from "../../../../../../packages/ai-core/guest-chat.mjs";
import { businessBody,businessResponse,ok } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request:Request){try{const body=await businessBody(request);const store=await resolveStoreContext(typeof body.storeId==='string'?body.storeId:null);return ok(await askGuestChat(getSupabaseServer(),store.storeId,body.question,body.locale));}catch(e){return businessResponse(request,e);}}
