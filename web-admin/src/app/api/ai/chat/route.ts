import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireAiActor } from "../../../../../backend/modules/ai-assist/actor";
import { aiErrorResponse, checkOrigin } from "../../../../../backend/modules/ai-assist/errors";
import { askAi, listConversations } from "../../../../../backend/modules/ai-assist/chat";
import { readBoundedJson } from "../../../../../../packages/ai-core/response.mjs";
export const runtime="nodejs";
async function handlerGET(request:Request) {
  try { const actor=await requireAiActor(request,"chat",new URL(request.url).searchParams.get("storeId"));
    return Response.json({items:await listConversations(actor)},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return aiErrorResponse(error); }
}
async function handlerPOST(request:Request) {
  try { checkOrigin(request); const value=await readBoundedJson(request) as {storeId?:string;question?:string;conversationId?:string;level?:string;locale?:string};
    const actor=await requireAiActor(request,"chat",value.storeId);
    return Response.json(await askAi(actor,value.question,value.conversationId,value.level,value.locale),{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return aiErrorResponse(error); }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
