import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";
import { AppError, toErrorMessage } from "../../../../backend/core/errors";
import { controlPlaneDb } from "../../../../backend/core/identity-db";
import {
  managerStoreIds,
  portalActor,
} from "../../../../backend/core/manager-scope";
import { storesManagementFacade } from "../../../../backend/modules/stores/facades/stores-management.facade";
import {
  enrichStoresWithTenancy,
  normalizeRequestedDockerTier,
  provisionDockerStore,
} from "../../../../backend/modules/stores/store-tenancy.service";
import {
  LocationError,
  resolveSelectedStoreAddress,
} from "../../../../../packages/location/index.mjs";

async function handlerGET(request: Request) {
  logger.info("List stores attempt");

  try {
    const actor = await portalActor(request);
    const start = Date.now();
    let items = await storesManagementFacade.listStores();
    if (actor.role === "manager") {
      const stores = await managerStoreIds(actor.id);
      items = items.filter((item) => stores.includes(item.store_id));
    }

    const enriched = await enrichStoresWithTenancy(request, actor, items);

    logger.info("List stores success", {
      count: enriched.items.length,
      backendMode: enriched.backendMode,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(enriched, { status: 200 });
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
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau" },
      { status: 500 },
    );
  }
}

async function handlerPOST(request: Request) {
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
      tier?: string | null;
      slot?: unknown;
      tenant_slot?: unknown;
      schema?: unknown;
      schema_label?: unknown;
      database?: unknown;
      database_label?: unknown;
      databaseKey?: unknown;
    };

    const dockerMode = selectBackend() === "docker-multitenant";
    if (
      body.slot !== undefined ||
      body.tenant_slot !== undefined ||
      body.schema !== undefined ||
      body.schema_label !== undefined ||
      body.database !== undefined ||
      body.database_label !== undefined ||
      body.databaseKey !== undefined
    ) {
      return NextResponse.json(
        {
          error:
            "Không được phép tự chỉ định tên slot, schema hoặc database từ trình duyệt",
        },
        { status: 400 },
      );
    }

    let requestedTier: "basic" | "pro" | "enterprise" | null = null;
    if (dockerMode) {
      requestedTier = normalizeRequestedDockerTier(body.tier);
      if (!requestedTier) {
        return NextResponse.json(
          {
            error:
              "Vui lòng chọn gói lưu trữ hợp lệ (Basic, Pro hoặc Enterprise)",
          },
          { status: 400 },
        );
      }
    }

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
    logger.info("Create store attempt", {
      name: body.name,
      tier: requestedTier,
    });

    const start = Date.now();
    let created;
    if (dockerMode) {
      const existingList = await storesManagementFacade.listStores();
      const normName = (body.name ?? "").trim().toLocaleLowerCase("vi");
      const normAddr = (body.address ?? "").trim().toLocaleLowerCase("vi");
      const duplicate = existingList.find(
        (s) =>
          s.name.trim().toLocaleLowerCase("vi") === normName &&
          s.address.trim().toLocaleLowerCase("vi") === normAddr,
      );
      if (duplicate) {
        const enrichedExisting = await enrichStoresWithTenancy(request, actor, [
          duplicate,
        ]);
        const item = enrichedExisting.items[0];
        if (
          item?.provisioning_status === "active" &&
          item?.routing_status === "healthy"
        ) {
          return NextResponse.json(
            {
              error:
                "Cửa hàng cùng tên và địa chỉ đã tồn tại và đang hoạt động",
            },
            { status: 409 },
          );
        }
        if (item?.tier && item.tier !== requestedTier) {
          return NextResponse.json(
            {
              error: `Cửa hàng đã được đăng ký ở gói ${item.tier.toUpperCase()}; không thể đổi gói khi tạo lại`,
            },
            { status: 409 },
          );
        }
        created = duplicate;
      }
    }

    if (!created) {
      created = await storesManagementFacade.createStore({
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
    }

    let provisioningError: string | null = null;
    if (dockerMode && requestedTier) {
      if (created.manager_id) {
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
            throw new AppError(
              "Store created but manager membership failed",
              503,
            );
          }
        }
      }
      try {
        await provisionDockerStore(request, created, requestedTier);
      } catch (provErr) {
        provisioningError =
          provErr instanceof Error
            ? provErr.message
            : "Cấp phát tenant chưa hoàn tất";
      }
    }

    const enriched = await enrichStoresWithTenancy(request, actor, [created]);
    const finalRow = enriched.items[0] ?? created;

    logger.info("Create store completed", {
      storeId: created.store_id,
      tier: requestedTier,
      provisioningError,
      duration_ms: Date.now() - start,
    });

    if (provisioningError) {
      return NextResponse.json(
        {
          ...finalRow,
          provisioningError,
        },
        { status: 202 },
      );
    }

    return NextResponse.json(finalRow, { status: 201 });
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
    return NextResponse.json(
      { error: "Lỗi hệ thống, vui lòng thử lại sau" },
      { status: 500 },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
