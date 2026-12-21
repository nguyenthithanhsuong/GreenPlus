import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import {
  resolveSelectedStoreAddress,
  LocationError,
} from "../../../../../../packages/location/index.mjs";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { NextResponse } from "next/server";
import { AppError, toErrorMessage } from "../../../../../backend/core/errors";
import { storesManagementFacade } from "../../../../../backend/modules/stores/facades/stores-management.facade";
import { StoresManagementRepository } from "../../../../../backend/modules/stores/stores-management.repository";
import { controlPlaneDb } from "../../../../../backend/core/identity-db";
import {
  extractAdminToken,
  portalTenantDb,
} from "../../../../../backend/core/portal-tenant-db";
import { syncCanonicalControl } from "../../../../../backend/core/canonical-control-sync";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { enrichStoresWithTenancy } from "../../../../../backend/modules/stores/store-tenancy.service";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{
    storeId: string;
  }>;
};

async function handlerPUT(request: Request, context: Context) {
  let storeId = "";
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin)
      return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    ({ storeId } = await context.params);
    const body = (await request.json()) as {
      name?: string;
      description?: string | null;
      address?: string;
      ward?: string | null;
      district?: string | null;
      city?: string | null;
      phone?: string | null;
      email?: string | null;
      managerId?: string;
      status?: "active" | "inactive" | "closed";
      latitude?: number | string | null;
      longitude?: number | string | null;
      openingTime?: string | null;
      closingTime?: string | null;
      tier?: unknown;
      slot?: unknown;
      schema?: unknown;
      database?: unknown;
    };

    if (
      body.tier !== undefined ||
      body.slot !== undefined ||
      body.schema !== undefined ||
      body.database !== undefined
    ) {
      return NextResponse.json(
        {
          error:
            "Không hỗ trợ thay đổi gói lưu trữ (tier) trực tiếp khi chỉnh sửa cửa hàng; cần quy trình chuyển dữ liệu riêng.",
        },
        { status: 400 },
      );
    }

    if (typeof body.address !== "string" &&
        (body.latitude !== undefined || body.longitude !== undefined))
      return NextResponse.json(
        { error: "Cần cung cấp địa chỉ cùng tọa độ khi cập nhật vị trí cửa hàng" },
        { status: 422 },
      );
    let location;
    if (typeof body.address === "string") {
      try {
        location = await resolveSelectedStoreAddress(
          [body.address, body.ward, body.district, body.city]
            .filter(Boolean)
            .join(", "),
          { latitude: body.latitude, longitude: body.longitude },
        );
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Địa chỉ cửa hàng không xác thực được",
          },
          { status: error instanceof LocationError ? error.status : 422 },
        );
      }
    }
    logger.info("Update store attempt", { storeId, name: body.name });

    const start = Date.now();
    const updated = await storesManagementFacade.updateStore({
      storeId,
      name: body.name,
      description: body.description,
      address: body.address,
      ward: body.ward,
      district: body.district,
      city: body.city,
      phone: body.phone,
      email: body.email,
      managerId: body.managerId,
      status: body.status,
      latitude: location?.latitude,
      longitude: location?.longitude,
      openingTime: body.openingTime,
      closingTime: body.closingTime,
    });

    if (selectBackend() === "docker-multitenant") {
      if (updated.manager_id) {
        const db = controlPlaneDb();
        const { data: mgr, error: managerError } = await db
          .from("users")
          .select("role_id")
          .eq("user_id", updated.manager_id)
          .maybeSingle();
        if (managerError || !mgr?.role_id) throw new AppError("Không thể xác minh quyền của quản lý cửa hàng", 503);
        const { error: membershipError } = await db.from("store_members").upsert(
          {
            store_id: updated.store_id,
            user_id: updated.manager_id,
            role_id: mgr.role_id,
            status: "active",
          },
          { onConflict: "store_id,user_id" },
        );
        if (membershipError) throw new AppError("Không thể đồng bộ quyền của quản lý cửa hàng", 503);
      }
      await syncCanonicalControl(request, {
        storeId: updated.store_id,
        userId: updated.manager_id ?? undefined,
        storeStatus: updated.status,
      });
    }

    logger.info("Update store success", {
      storeId,
      duration_ms: Date.now() - start,
    });

    const enriched = await enrichStoresWithTenancy(request, actor, [updated]);
    return NextResponse.json(enriched.items[0] ?? updated, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Update store failed", { storeId, message: error.message });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("Update store unexpected error", {
      storeId,
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

async function handlerPATCH(request: Request, context: Context) {
  let storeId = "";
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    ({ storeId } = await context.params);
    const body = (await request.json()) as {
      status?: "active" | "inactive" | "closed";
      tier?: unknown;
      slot?: unknown;
      schema?: unknown;
      database?: unknown;
    };

    if (
      body.tier !== undefined ||
      body.slot !== undefined ||
      body.schema !== undefined ||
      body.database !== undefined
    ) {
      return NextResponse.json(
        {
          error:
            "Không hỗ trợ thay đổi gói lưu trữ (tier) trực tiếp; cần quy trình chuyển dữ liệu riêng.",
        },
        { status: 400 },
      );
    }

    if (typeof body.status === "undefined") {
      logger.warn("Patch store status failed - missing status", { storeId });
      return NextResponse.json(
        { error: "status is required" },
        { status: 400 },
      );
    }

    logger.info("Change store status attempt", {
      storeId,
      status: body.status,
    });

    const start = Date.now();
    const updated = await storesManagementFacade.changeStatus(
      storeId,
      body.status,
    );
    await syncCanonicalControl(request, {
      storeId: updated.store_id,
      storeStatus: updated.status,
    });

    logger.info("Change store status success", {
      storeId,
      status: body.status,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Change store status failed", {
        storeId,
        message: error.message,
      });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("Change store status unexpected error", {
      storeId,
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

async function handlerDELETE(request: Request, context: Context) {
  let storeId = "";
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
    }
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    ({ storeId } = await context.params);
    logger.info("Delete store attempt", { storeId });

    const start = Date.now();
    if (selectBackend() === "docker-multitenant") {
      const existing = await new StoresManagementRepository().findById(storeId);
      if (!existing) {
        return NextResponse.json({ error: "Store not found" }, { status: 404 });
      }
      const enriched = await enrichStoresWithTenancy(request, actor, [existing]);
      const target = enriched.items[0];
      if (target?.store_id !== storeId || target.routing_status !== "healthy") {
        throw new AppError("Không thể xác minh kết nối dữ liệu của cửa hàng", 503);
      }
      const sessionToken = extractAdminToken(request);
      if (!sessionToken) throw new AppError("Unauthorized", 401);
      const tenant = portalTenantDb(sessionToken, storeId);
      const dependencies = await Promise.all([
        tenant.from("orders").select("order_id", { count: "exact", head: true }),
        tenant.from("products").select("product_id", { count: "exact", head: true }),
        tenant.from("inventory_transactions").select("*", { count: "exact", head: true }),
        tenant.from("subscriptions").select("*", { count: "exact", head: true }),
      ]);
      if (dependencies.some(({ error, count }) => error || count === null || !Number.isSafeInteger(count) || count < 0)) {
        throw new AppError("Không thể xác minh dữ liệu phụ thuộc của cửa hàng", 503);
      }
      if (dependencies.some(({ count }) => (count ?? 0) > 0)) {
        throw new AppError("Cửa hàng đang có dữ liệu nghiệp vụ. Hãy chuyển sang trạng thái ngừng hoạt động.", 409);
      }
      const { data: deletedOk, error: delErr } = await controlPlaneDb().rpc(
        "gp_admin_delete_store",
        { p_store_id: storeId },
      );
      if (delErr) {
        if (delErr.code === "23503") {
          return NextResponse.json(
            { error: "Không thể xóa cửa hàng đang có nhân sự hoặc dữ liệu gắn trực tiếp" },
            { status: 409 },
          );
        }
        throw new Error(delErr.message);
      }
      if (!deletedOk) {
        return NextResponse.json({ error: "Store not found" }, { status: 404 });
      }
    } else {
      await storesManagementFacade.deleteStore(storeId);
    }
    await syncCanonicalControl(request, { deletedStoreId: storeId });

    logger.info("Delete store success", {
      storeId,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Delete store failed", { storeId, message: error.message });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("Delete store unexpected error", {
      storeId,
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
export const PATCH = withProviderRoute(handlerPATCH);
export const DELETE = withProviderRoute(handlerDELETE);
