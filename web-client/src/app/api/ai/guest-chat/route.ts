import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { guestTenantDb } from "../../../../../backend/core/portal-db";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { askGuestChat } from "../../../../../../packages/ai-core/guest-chat.mjs";
import { businessBody,businessResponse,ok } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

async function handlerPOST(request:Request){try{const body=await businessBody(request);const store=await resolveStoreContext(typeof body.storeId==='string'?body.storeId:null);return ok(await askGuestChat(guestTenantDb(store.storeId),store.storeId,body.question,body.locale));}catch(e){return businessResponse(request,e);}}

export const POST = withProviderRoute(handlerPOST);
