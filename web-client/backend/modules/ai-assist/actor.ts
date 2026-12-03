import { canUseClientPortal } from "../../../../packages/supabase-shared/src/client-portal-policy.mjs";
import { requireCustomerIdentity } from "../../core/request-auth";
import { resolveStoreContext } from "../../core/store-context";
import { supabaseServer } from "../../core/supabase";
import { canAi } from "../../../../packages/ai-core/policy.mjs";

export async function requireCustomerAi(request:Request,ability:string,requestedStore?:string|null) {
  const identity=await requireCustomerIdentity(request);
  const {data,error}=await supabaseServer.from("users").select("user_id,status,roles(role_name)")
    .eq("user_id",identity.userId).maybeSingle();
  const relation=data?.roles as unknown as {role_name?:string}|{role_name?:string}[]|null;
  const role=Array.isArray(relation)?relation[0]?.role_name:relation?.role_name;
  if (error || !data || data.status!=="active" || !canUseClientPortal(role)) throw Object.assign(new Error("Tài khoản không có quyền Customer"),{status:403});
  if (!canAi("customer",ability)) throw Object.assign(new Error("Không có quyền"),{status:403});
  const store=await resolveStoreContext(requestedStore,identity);
  return {userId:identity.userId,role:"customer" as const,storeId:store.storeId,storeIds:[store.storeId]};
}
