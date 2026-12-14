import { NextResponse } from "next/server";
import { VN_PROVINCES_2025 } from "../../../../../backend/modules/addresses/vn-admin-units";

export const runtime = "nodejs";

export async function GET() {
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
