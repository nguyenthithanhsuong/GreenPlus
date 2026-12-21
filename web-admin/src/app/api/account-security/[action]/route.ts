import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { currentStaffSurface } from "@/lib/staff-surface";
import { accountAction } from "../../../../../../packages/supabase-shared/src/account-actions.mjs";
import { identityDb as supabaseServer } from "../../../../../backend/core/identity-db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
type Context={params:Promise<{action:string}>};
async function handle(request:Request,context:Context){return accountAction(supabaseServer,"admin",request,(await context.params).action,{staffSurface:currentStaffSurface});}
const handlerGET=handle;
const handlerPOST=handle;

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
