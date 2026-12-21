import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { accountAction } from "../../../../../../packages/supabase-shared/src/account-actions.mjs";
import { shipperIdentityDb as shipperDb } from "../../../../server/identity-db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
type Context={params:Promise<{action:string}>};
async function handle(request:Request,context:Context){return accountAction(shipperDb(),"shipper",request,(await context.params).action);}
const handlerGET=handle;
const handlerPOST=handle;

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
