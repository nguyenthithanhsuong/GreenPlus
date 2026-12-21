import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { priceManagementFacade } from "../../../../../backend/modules/prices/facades/price-management.facade";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{
    priceId: string;
  }>;
};

const handlerPUT = withSentry(async (request: Request, context: Context) => {
  const { priceId } = await context.params;
  const force = new URL(request.url).searchParams.get("force") === "true";

  logger.info("Update price attempt", { priceId, force });

  const body = (await request.json()) as {
    batchId?: string | null;
    price?: number;
    date?: string;
    status?: "pending" | "active" | "inactive" | null;
  };

  const start = Date.now();

  const updated = await priceManagementFacade.updatePrice({
    priceId,
    batchId: body.batchId,
    price: typeof body.price === "number" ? Number(body.price) : undefined,
    date: typeof body.date === "string" ? body.date : undefined,
    status:
      typeof body.status === "string"
        ? body.status
        : body.status === null
          ? null
          : undefined,
    force,
  });

  logger.info("Update price success", {
    priceId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(updated, { status: 200 });
});

const handlerDELETE = withSentry(async (request: Request, context: Context) => {
  const { priceId } = await context.params;
  const force = new URL(request.url).searchParams.get("force") === "true";

  logger.info("Delete price attempt", { priceId, force });

  const start = Date.now();

  await priceManagementFacade.deletePrice(priceId, force);

  logger.info("Delete price success", {
    priceId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ deleted: true }, { status: 200 });
});

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
export const DELETE = withProviderRoute(handlerDELETE);
