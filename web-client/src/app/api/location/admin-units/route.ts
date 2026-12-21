import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { VN_PROVINCES_2025 } from "../../../../../backend/modules/addresses/vn-admin-units";

export const runtime = "nodejs";

async function handlerGET() {
  return NextResponse.json(
    {
      version: "vn-2025-2tier",
      provinces: VN_PROVINCES_2025,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    },
  );
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
