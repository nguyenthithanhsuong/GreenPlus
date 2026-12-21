import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import {
  requireShipper,
  listMyDeliveries,
  ShipperDeliveryError,
} from "../../../../../backend/modules/delivery-tracking/shipper-delivery.service";
export const runtime = "nodejs";
async function handlerGET(request: Request) {
  try {
    const employeeId = await requireShipper(request);
    const items = await listMyDeliveries(employeeId);
    return NextResponse.json(
      { items, total: items.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof ShipperDeliveryError
            ? error.message
            : "Unexpected error",
      },
      {
        status: error instanceof ShipperDeliveryError ? error.status : 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
