import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { portalActor } from "../../../../../../backend/core/manager-scope";
import { createServiceRoleSupabaseClient } from "../../../../../../backend/core/supabase";
import { controlPlaneDb } from "../../../../../../backend/core/identity-db";
import { extractAdminToken, portalTenantDb } from "../../../../../../backend/core/portal-tenant-db";
import { AppError } from "../../../../../../backend/core/errors";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function handlerGET(request: Request) {
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });
    const id = new URL(request.url).searchParams.get("storeId") ?? "";
    if (!uuid.test(id)) return NextResponse.json({ error: "Cửa hàng không hợp lệ" }, { status: 400, headers });
    const docker = selectBackend() === "docker-multitenant";
    const metaDb = docker ? controlPlaneDb() : createServiceRoleSupabaseClient();
    const { data: store, error } = await metaDb.from("stores").select("store_id,name,status")
      .eq("store_id", id).maybeSingle();
    if (error || !store) return NextResponse.json({ error: "Không tìm thấy cửa hàng" }, { status: 404, headers });
    const db = docker ? portalTenantDb(extractAdminToken(request), id) : metaDb;
    const [products, orders, promotions, inventory] = await Promise.all([
      db.from("products").select("product_id", { head: true, count: "exact" }).eq("store_id", id),
      db.from("orders").select("order_id", { head: true, count: "exact" }).eq("store_id", id),
      db.from("promotions").select("id", { head: true, count: "exact" }).eq("store_id", id).eq("status", "active"),
      db.from("inventory").select("inventory_id", { head: true, count: "exact" }).eq("store_id", id),
    ]);
    if ([products,orders,promotions,inventory].some(row => row.error)) {
      return NextResponse.json({ error: "Không thể thống kê cửa hàng" }, { status: 503, headers });
    }
    return NextResponse.json({ store, stats: {
      products: products.count ?? 0, orders: orders.count ?? 0,
      promotions: promotions.count ?? 0, inventory: inventory.count ?? 0,
    }}, { headers });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode, headers });
    }
    return NextResponse.json({ error: "Không có quyền hoặc phiên hết hạn" }, { status: 403, headers });
  }
}

export const GET = withProviderRoute(handlerGET);
