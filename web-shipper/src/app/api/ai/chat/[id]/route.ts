import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireShipperAi } from "../../../../../server/ai-actor";
import { shipperTenantDb } from "../../../../../server/portal-db";
import { readStoreChat } from "../../../../../../../packages/ai-core/chat-server.mjs";
import { apiFailure } from "../../../../../../../packages/ai-core/response.mjs";
export const runtime="nodejs";
async function handlerGET(request:Request,{params}:{params:Promise<{id:string}>}) {
  try { const actor=await requireShipperAi(request,"chat",new URL(request.url).searchParams.get("storeId"));
    return Response.json({items:await readStoreChat(shipperTenantDb(request, actor.storeId),actor,(await params).id)},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
