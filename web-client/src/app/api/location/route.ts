import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { LocationError } from "../../../../../packages/location/index.mjs";
import { geocodeCustomerAddress } from "../../../../backend/modules/addresses/vn-address-resolver";

export const runtime = "nodejs";

async function handlerGET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const q = params.get("q") ?? "";
    const province = params.get("province") ?? undefined;
    const ward = params.get("ward") ?? undefined;
    const items = await geocodeCustomerAddress(q, { province, ward });
    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Không thể định vị địa chỉ",
      },
      {
        status: error instanceof LocationError ? error.status : 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
