import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { identityDb as supabaseServer } from "../../../../backend/core/identity-db";
export const runtime = "nodejs";
async function handlerGET() {
  try {
    const { data, error } = await supabaseServer
      .from("stores")
      .select(
        "store_id,name,address,ward,district,city,latitude,longitude,opening_time,closing_time,status",
      )
      .eq("status", "active")
      .order("name");
    if (error) throw error;
    return NextResponse.json(
      { items: data ?? [] },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Không thể tải danh sách cửa hàng" },
      { status: 503 },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
