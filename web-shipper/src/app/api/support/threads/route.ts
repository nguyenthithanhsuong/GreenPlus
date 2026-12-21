import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireShipperAi } from "../../../../server/ai-actor";
import { shipperTenantDb } from "../../../../server/portal-db";
import { apiFailure, requireJsonOrigin, readBoundedJson } from "../../../../../../packages/ai-core/response.mjs";
import { listThreads, startThread } from "../../../../../../packages/ai-core/support-server.mjs";
export const runtime="nodejs";
async function actorFor(request:Request,storeId?:string|null) {
  const actor=await requireShipperAi(request,"support.read",storeId);
  return actor;
}

async function handlerGET(request:Request) {
  try { const actor=await actorFor(request,new URL(request.url).searchParams.get("storeId"));
    return Response.json({items:await listThreads(shipperTenantDb(request, actor.storeId),actor)},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return apiFailure(error); }
}
async function handlerPOST(request:Request) {
  try { requireJsonOrigin(request); const body=await readBoundedJson(request) as {storeId?:string;orderId:string};
    const actor=await actorFor(request,body.storeId);
    return Response.json(await startThread(shipperTenantDb(request, actor.storeId),actor,body.orderId));
  } catch(error) { return apiFailure(error); }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
