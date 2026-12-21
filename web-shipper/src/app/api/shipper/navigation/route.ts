import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { businessBody, businessResponse, failure, ok, uuid } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { roadRoute } from "../../../../../../packages/location/road-routing.mjs";
import { validDeliveryFix } from "../../../../../../packages/location/delivery-fix.mjs";
import { requireDeliveryOperator, requireShipper } from "../../../../server/shipper-auth";
import { getShipperMapDetails } from "../../../../server/shipper-deliveries";

export const runtime = "nodejs";

async function handlerPOST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) throw failure("FORBIDDEN", 403);
    const user = await requireShipper();
    requireDeliveryOperator(user);
    const { orderIds, origin } = await businessBody(request);
    if (!Array.isArray(orderIds) || orderIds.length < 2 || orderIds.length > 5
      || new Set(orderIds).size !== orderIds.length) throw failure("INVALID", 400);
    if (origin !== null && !validDeliveryFix(origin)) throw failure("INVALID", 400);
    const orders = await Promise.all(orderIds.map(id => getShipperMapDetails(user, uuid(id), request)));
    const stops = orders.flatMap(order => {
      if (!["assigned", "picked_up", "delivering"].includes(order.status) || !order.dropoff
        || (order.status === "assigned" && !order.pickup)) throw failure("INVALID", 422);
      const dropoff = { ...order.dropoff, label: `Điểm giao #${order.orderId.slice(0, 8)}` };
      return order.status === "assigned" && order.pickup
        ? [{ ...order.pickup, label: `Điểm lấy #${order.orderId.slice(0, 8)}` }, dropoff]
        : [dropoff];
    });
    if (origin) {
      stops.unshift({ lat: origin.latitude, lng: origin.longitude, label: "Vị trí thiết bị" });
    } else {
      const first = orders[0];
      if (!first.pickup) throw failure("INVALID", 422);
      if (first.status !== "assigned") stops.unshift({ ...first.pickup, label: "Điểm lấy đã lưu" });
    }
    const route = await roadRoute(stops.map(({ lat, lng }) => ({ latitude: lat, longitude: lng })));
    return ok({ ...route, stops });
  } catch (error) {
    return businessResponse(request, error);
  }
}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
