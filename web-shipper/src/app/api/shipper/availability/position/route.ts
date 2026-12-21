import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessBody, businessResponse, failure, ok, rpcResult, uuid } from "../../../../../../../packages/supabase-shared/src/business-api.mjs";
import { validDeliveryFix } from "../../../../../../../packages/location/delivery-fix.mjs";
import { requireShipper, requireDeliveryOperator } from "../../../../../server/shipper-auth";
import { shipperDb } from "../../../../../server/shipper-db";

export const runtime = "nodejs";

async function handlerPOST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) throw failure("FORBIDDEN", 403);
    const actor = await requireShipper();
    requireDeliveryOperator(actor);
    const body = await businessBody(request);
    const storeId = uuid(body.storeId);
    const stop = body.stop === true;
    const fix = { latitude: body.latitude, longitude: body.longitude, accuracy: body.accuracy, capturedAt: body.capturedAt };
    if (!stop && !validDeliveryFix(fix)) throw failure("INVALID", 400);
    if (selectBackend() === "docker-multitenant") {
      return ok(await canonicalAction(request, "shipper", storeId)("dispatch-publish", stop ? { stop } : fix));
    }
    return ok(rpcResult(await shipperDb().rpc("gp_write_dispatch_fix", {
      p_actor: actor.user_id, p_store: storeId, p_lat: stop ? null : fix.latitude,
      p_lon: stop ? null : fix.longitude, p_accuracy: stop ? null : fix.accuracy,
      p_captured_at: stop ? null : fix.capturedAt, p_stop: stop,
    })));
  } catch (error) {
    return businessResponse(request, error);
  }
}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
