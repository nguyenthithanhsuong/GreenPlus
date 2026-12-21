import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import {
  requireShipper,
  requireDeliveryOperator,
  shipperApiError,
  ShipperError,
} from "../../../../server/shipper-auth";
import { shipperDb } from "../../../../server/shipper-db";
import { listShipperDeliveries } from "../../../../server/shipper-deliveries";
import { canAi } from "../../../../../../packages/ai-core/policy.mjs";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
async function handlerGET() {
  try {
    const user = await requireShipper();
    if (user.role_name === "admin")
      return NextResponse.json(
        { userId: user.user_id, preview: true, stores: [], orders: [] },
        { headers },
      );
    requireDeliveryOperator(user);
    if (!canAi("shipper", "support.read"))
      throw new ShipperError(
        "Không có quyền liên lạc",
        403,
        "SUPPORT_FORBIDDEN",
      );
    const [members, orders] = await Promise.all([
      shipperDb()
        .from("store_members")
        .select("store_id,stores(name)")
        .eq("user_id", user.user_id)
        .eq("status", "active")
        .order("store_id")
        .limit(100),
      listShipperDeliveries(user),
    ]);
    if (members.error)
      throw new ShipperError(
        "Không tải được cửa hàng được phân quyền",
        503,
        "SUPPORT_CONTEXT_FAILED",
      );
    const rows = (members.data ?? []) as unknown as {
      store_id: string;
      stores: { name: string | null } | null;
    }[];
    const stores = rows.map((row) => ({
      id: row.store_id,
      name: row.stores?.name || "Cửa hàng #" + row.store_id.slice(0, 8),
    }));
    return NextResponse.json(
      { userId: user.user_id, preview: false, stores, orders },
      { headers },
    );
  } catch (error) {
    const result = shipperApiError(error);
    return NextResponse.json(
      { error: result.message, code: result.code },
      { status: result.status, headers },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
