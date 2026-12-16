import {
  resolveSelectedStoreAddress,
  LocationError,
} from "../../../../../packages/location/index.mjs";
import {
  portalActor,
  managerStoreIds,
} from "../../../../backend/core/manager-scope";
import { NextResponse } from "next/server";
import { AppError, toErrorMessage } from "../../../../backend/core/errors";
import { storesManagementFacade } from "../../../../backend/modules/stores/facades/stores-management.facade";
import { controlPlaneDb } from "../../../../backend/core/identity-db";
import { syncCanonicalControl } from "../../../../backend/core/canonical-control-sync";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";

export async function GET(request: Request) {
  logger.info("List stores attempt");

  try {
    const actor = await portalActor(request);
    const start = Date.now();
    let items = await storesManagementFacade.listStores();
    if (actor.role === "manager") {
      const stores = await managerStoreIds(actor.id);
      items = items.filter((item) => stores.includes(item.store_id));
    }

    logger.info("List stores success", {
      count: items.length,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json({ items, total: items.length }, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("List stores failed", { message: error.message });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("List stores unexpected error", {
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin")
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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

    let location;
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
    logger.info("Create store attempt", { name: body.name });

    const start = Date.now();
    const created = await storesManagementFacade.createStore({
      name: body.name ?? "",
      description: body.description,
      address: body.address ?? "",
      ward: body.ward,
      district: body.district,
      city: body.city,
      phone: body.phone,
      email: body.email,
      managerId: body.managerId ?? "",
      status: body.status,
      latitude: location.latitude,
      longitude: location.longitude,
      openingTime: body.openingTime,
      closingTime: body.closingTime,
    });

    if (selectBackend() === "docker-multitenant" && created.manager_id) {
      const { data: mgr } = await controlPlaneDb()
        .from("users")
        .select("role_id")
        .eq("user_id", created.manager_id)
        .maybeSingle();
      if (mgr?.role_id) {
        const { error: memberError } = await controlPlaneDb()
          .from("store_members")
          .upsert(
            {
              store_id: created.store_id,
              user_id: created.manager_id,
              role_id: mgr.role_id,
              status: "active",
            },
            { onConflict: "store_id,user_id" },
          );
        if (memberError) {
          throw new AppError("Store created but manager membership failed", 503);
        }
      }
      await syncCanonicalControl(request, {
        storeId: created.store_id,
        userId: created.manager_id,
        storeStatus: created.status,
      });
    }

    logger.info("Create store success", {
      storeId: created.store_id,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Create store failed", { message: error.message });
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logger.error("Create store unexpected error", {
      error: toErrorMessage(error),
    });
    return NextResponse.json({ error: "Lỗi hệ thống, vui lòng thử lại sau" }, { status: 500 });
  }
}
