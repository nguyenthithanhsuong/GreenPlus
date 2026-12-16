import {
  resolveSelectedStoreAddress,
  LocationError,
} from "../../../../../../packages/location/index.mjs";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { NextResponse } from "next/server";
import { AppError, toErrorMessage } from "../../../../../backend/core/errors";
import { storesManagementFacade } from "../../../../../backend/modules/stores/facades/stores-management.facade";
import { controlPlaneDb } from "../../../../../backend/core/identity-db";
import { syncCanonicalControl } from "../../../../../backend/core/canonical-control-sync";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{
    storeId: string;
  }>;
};

export async function PUT(request: Request, context: Context) {
  let storeId = "";
  try {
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
    };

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
        const { data: mgr } = await controlPlaneDb()
          .from("users")
          .select("role_id")
          .eq("user_id", updated.manager_id)
          .maybeSingle();
        if (mgr?.role_id) {
          await controlPlaneDb()
            .from("store_members")
            .upsert(
              {
                store_id: updated.store_id,
                user_id: updated.manager_id,
                role_id: mgr.role_id,
                status: "active",
              },
              { onConflict: "store_id,user_id" },
            );
        }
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

    return NextResponse.json(updated, { status: 200 });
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

export async function PATCH(request: Request, context: Context) {
  let storeId = "";
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    ({ storeId } = await context.params);
    const body = (await request.json()) as {
      status?: "active" | "inactive" | "closed";
    };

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

export async function DELETE(request: Request, context: Context) {
  let storeId = "";
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    ({ storeId } = await context.params);
    logger.info("Delete store attempt", { storeId });

    const start = Date.now();
    if (selectBackend() === "docker-multitenant") {
      await controlPlaneDb().from("store_members").delete().eq("store_id", storeId);
    }
    await storesManagementFacade.deleteStore(storeId);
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
