import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireAiActor } from "../../../../../../backend/modules/ai-assist/actor";
import { aiErrorResponse, checkOrigin } from "../../../../../../backend/modules/ai-assist/errors";
import { removeKnowledge } from "../../../../../../backend/modules/ai-assist/knowledge";
export const runtime="nodejs";
async function handlerDELETE(request:Request,{params}:{params:Promise<{id:string}>}) {
  try { const actor=await requireAiActor(request,"knowledge.write",new URL(request.url).searchParams.get("storeId"));
    checkOrigin(request); return Response.json(await removeKnowledge(actor,(await params).id));
  } catch(error) { return aiErrorResponse(error); }
}

// Explicit public FAQ publishing; existing approved customer-only answers remain private by default.
import { aiDb } from "../../../../../../backend/modules/ai-assist/db";
import { validUuid } from "../../../../../../../packages/ai-core/policy.mjs";
import { readBoundedJson } from "../../../../../../../packages/ai-core/response.mjs";
async function handlerPATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
  try {
    const body=await readBoundedJson(request,{maxBytes:4096});
    const actor=await requireAiActor(request,"knowledge.write",typeof body.storeId==="string"?body.storeId:null);
    const {id}=await params;
    if(actor.role!=="manager")return Response.json({error:"Forbidden"},{status:403});
    if(!validUuid(id)||typeof body.guestVisible!=="boolean")return Response.json({error:"Invalid input"},{status:400});
    const {data,error}=await aiDb().from("ai_knowledge").update({guest_visible:body.guestVisible}).eq("id",id).eq("store_id",actor.storeId).eq("audience","customer").eq("enabled",true).eq("review_status","approved").is("deleted_at",null).select("id,guest_visible").maybeSingle();
    if(error)return Response.json({error:"Service unavailable"},{status:503});
    if(!data)return Response.json({error:"Not found"},{status:404});
    return Response.json(data,{headers:{"Cache-Control":"no-store"}});
  }catch(error){return aiErrorResponse(error);}
}

export const dynamic = "force-dynamic";

export const DELETE = withProviderRoute(handlerDELETE);
export const PATCH = withProviderRoute(handlerPATCH);
