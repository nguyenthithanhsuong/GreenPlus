import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { activeTenantScope } from "../../../../../../web-admin/backend/core/tenant-store";
import { requireStorePermissionForUser } from "../../../../../../web-admin/backend/core/authorization";
import { controlPlaneDb } from "../../../../../../web-admin/backend/core/identity-db";
import { businessResponse, failure, ok, rpcResult } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { rankDispatchCandidates } from "../../../../../../packages/location/dispatch-ranking.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Candidate = { user_id: string; shipper_name: string; available: boolean; active_deliveries: number; position: unknown };
type Dispatch = { pickup: {latitude: number; longitude: number; name: string} | null; items: Candidate[] };

const fleet = withSentry(async (request: Request) => {
  try {
    const recommend = request.method === "POST";
    if (recommend && request.headers.get("origin") !== new URL(request.url).origin) throw failure("FORBIDDEN", 403);
    const scope = activeTenantScope();
    const storeId = scope?.storeIds[0];
    if (!scope || !storeId) throw failure("FORBIDDEN", 403);
    await requireStorePermissionForUser(scope.userId, storeId, "orders.assign");
    const canonical = selectBackend() === "docker-multitenant" ? canonicalAction(request, "admin", storeId) : null;
    const readCandidates = () => canonical
      ? canonical("admin-dispatch-candidates", {})
      : controlPlaneDb().rpc("gp_staff_dispatch_candidates", { p_actor: scope.userId, p_store: storeId }).then(rpcResult);
    const readDeliveries = recommend ? [] : canonical
      ? canonical("admin-delivery-fleet", {})
      : controlPlaneDb().rpc("gp_staff_delivery_locations", { p_actor: scope.userId, p_store: storeId }).then(rpcResult);
    const [items, dispatch] = await Promise.all([readDeliveries,readCandidates()]);
    if (!Array.isArray(items)) throw failure("UNAVAILABLE", 503);
    if (!dispatch || typeof dispatch !== "object" || !("items" in dispatch) || !Array.isArray(dispatch.items)) {
      throw failure("UNAVAILABLE", 503);
    }
    const data = dispatch as Dispatch;
    if (!recommend) return ok({ storeId, items, dispatch: data });
    const ranked = await rankDispatchCandidates(data, async () => {
      await requireStorePermissionForUser(scope.userId, storeId, "orders.assign");
      const current = await readCandidates();
      if (!current || typeof current !== "object" || !("items" in current) || !Array.isArray(current.items))
        throw failure("UNAVAILABLE", 503);
      return current as Dispatch;
    });
    return ok({ storeId, ...ranked });
  } catch (error) {
    return businessResponse(request, error);
  }
});

const handlerGET = fleet;
const handlerPOST = fleet;

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
