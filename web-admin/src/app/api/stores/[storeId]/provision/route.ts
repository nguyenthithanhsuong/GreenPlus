import { withProviderRoute } from "../../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { AppError, toErrorMessage } from "../../../../../../backend/core/errors";
import { portalActor } from "../../../../../../backend/core/manager-scope";
import { StoresManagementRepository } from "../../../../../../backend/modules/stores/stores-management.repository";
import {
  enrichStoresWithTenancy,
  normalizeRequestedDockerTier,
  provisionDockerStore,
} from "../../../../../../backend/modules/stores/store-tenancy.service";

type Context = {
  params: Promise<{ storeId: string }>;
};

async function handlerPOST(request: Request, context: Context) {
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (selectBackend() !== "docker-multitenant") {
      return NextResponse.json(
        { error: "Provisioning chỉ áp dụng trong chế độ Docker Multi-tenancy" },
        { status: 400 },
      );
    }
    const { storeId } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) {
      return NextResponse.json({ error: "Mã cửa hàng không hợp lệ" }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as { tier?: string | null };
    const repo = new StoresManagementRepository();
    const store = await repo.findById(storeId.toLowerCase());
    if (!store) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }

    const current = await enrichStoresWithTenancy(request, actor, [store]);
    const item = current.items[0];
    const requested = normalizeRequestedDockerTier(body.tier);
    const effectiveTier = item?.tier ?? requested;

    if (!effectiveTier) {
      return NextResponse.json(
        { error: "Cửa hàng chưa có gói lưu trữ trong catalog; hãy chọn Basic, Pro hoặc Enterprise" },
        { status: 400 },
      );
    }
    if (item?.tier && requested && item.tier !== requested) {
      return NextResponse.json(
        {
          error: `Cửa hàng đang gắn với gói ${item.tier.toUpperCase()}; không thể tự ý đổi sang ${requested.toUpperCase()}`,
        },
        { status: 409 },
      );
    }

    await provisionDockerStore(request, store, effectiveTier);
    const refreshed = await enrichStoresWithTenancy(request, actor, [store]);
    return NextResponse.json(refreshed.items[0], { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: toErrorMessage(error) || "Không thể đồng bộ / cấp phát tenant" },
      { status: 500 },
    );
  }
}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
