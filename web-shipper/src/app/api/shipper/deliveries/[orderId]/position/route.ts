import { withProviderRoute } from "../../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { requireShipper, requireDeliveryOperator } from "../../../../../../server/shipper-auth";
import { shipperDb } from "../../../../../../server/shipper-db";
import { businessBody, businessResponse, failure, rpcResult, uuid, ok } from "../../../../../../../../packages/supabase-shared/src/business-api.mjs";
import { validDeliveryFix } from "../../../../../../../../packages/location/delivery-fix.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";

async function handlerPOST(request: Request, context: { params: Promise<{ orderId: string }> }) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) throw failure("FORBIDDEN", 403);
    const user = await requireShipper();
    requireDeliveryOperator(user);
    const body = await businessBody(request);
    const orderId = uuid((await context.params).orderId);
    const stop = body.stop === true;
    const fix = { latitude: body.latitude, longitude: body.longitude, accuracy: body.accuracy, capturedAt: body.capturedAt };
    if (!stop && !validDeliveryFix(fix)) throw failure("INVALID", 400);
    if (selectBackend() === "docker-multitenant") {
      return ok(await canonicalAction(request, "shipper", body.storeId)("delivery-publish", {
        orderId, ...(stop ? { stop } : fix),
      }));
    }
    return ok(rpcResult(await shipperDb().rpc("gp_write_delivery_fix", {
      p_user: user.user_id, p_order: orderId, p_lat: stop ? null : fix.latitude,
      p_lon: stop ? null : fix.longitude, p_accuracy: stop ? null : fix.accuracy,
      p_captured_at: stop ? null : fix.capturedAt, p_stop: stop,
    })));
  } catch (error) {
    return businessResponse(request, error);
  }
}

export const POST = withProviderRoute(handlerPOST);
