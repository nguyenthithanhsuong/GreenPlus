import { withProviderRoute } from "../../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import {
  requireShipper,
  shipperApiError,
} from "../../../../../../server/shipper-auth";
import { getShipperMapDetails } from "../../../../../../server/shipper-deliveries";
import { roadRoute } from "../../../../../../../../packages/location/road-routing.mjs";
export const runtime = "nodejs";
async function handlerGET(
  request: Request,
  ctx: { params: Promise<{ orderId: string }> },
) {
  try {
    const user = await requireShipper();
    const { orderId } = await ctx.params;
    const result = await getShipperMapDetails(user, orderId, request);
    const { pickup, dropoff } = result;
    let road = null;
    if (pickup && dropoff && result.status !== "delivered") {
      try {
        road = await roadRoute([pickup, dropoff].map(({ lat, lng }) => ({ latitude: lat, longitude: lng })));
      } catch {
        // Stops still support explicit navigation when road geometry is unavailable.
      }
    }
    return NextResponse.json({ ...result, road }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const result = shipperApiError(error);
    return NextResponse.json(
      { error: result.message, code: result.code },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
