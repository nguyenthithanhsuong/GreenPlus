import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalCatalogRoute } from "../../../../../../packages/supabase-shared/src/canonical-catalog.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveSelectedStoreId } from "../../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { productManagementFacade } from "../../../../../backend/modules/products/facades/product-management.facade";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{
    productId: string;
  }>;
};

type DeleteProductBody = {
  force?: boolean;
};

const legacyPUT = withSentry(async (request: Request, context: Context) => {
  const { productId } = await context.params;

  const body = (await request.json()) as {
    categoryId?: string | null;
    name?: string;
    description?: string | null;
    unit?: string;
    imageUrl?: string | null;
    nutrition?: string | null;
    status?: "active" | "inactive";
  };

  logger.info("Update product attempt", {
    productId,
    name: body.name,
  });

  const start = Date.now();

  const updated = await productManagementFacade.updateProduct({
    productId,
    categoryId: body.categoryId,
    name: body.name,
    description: body.description,
    unit: body.unit,
    imageUrl: body.imageUrl,
    nutrition: body.nutrition,
    status: body.status,
  });

  logger.info("Update product success", {
    productId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(updated, { status: 200 });
});

const legacyPATCH = withSentry(async (request: Request, context: Context) => {
  const { productId } = await context.params;

  const body = (await request.json()) as {
    action?: "activate" | "deactivate";
    status?: "active" | "inactive";
  };

  const statusToSet =
    body.action === "activate"
      ? "active"
      : body.action === "deactivate"
        ? "inactive"
        : body.status;

  if (!statusToSet) {
    logger.warn("Change product status failed - missing status", { productId });

    return NextResponse.json(
      { error: "action or status is required" },
      { status: 400 },
    );
  }

  logger.info("Change product status attempt", {
    productId,
    status: statusToSet,
  });

  const start = Date.now();

  const updated = await productManagementFacade.changeStatus(
    productId,
    statusToSet,
  );

  logger.info("Change product status success", {
    productId,
    status: statusToSet,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(updated, { status: 200 });
});

const legacyDELETE = withSentry(async (request: Request, context: Context) => {
  const { productId } = await context.params;

  const body = (await request
    .json()
    .catch((): DeleteProductBody => ({}))) as DeleteProductBody;

  logger.info("Delete product attempt", {
    productId,
    force: !!body.force,
  });

  const start = Date.now();

  await productManagementFacade.deleteProduct(productId, Boolean(body.force));

  logger.info("Delete product success", {
    productId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ deleted: true }, { status: 200 });
});

async function dockerCatalog(request: Request, context: Context) {
  try {
    const id = (await context.params).productId;
    return await canonicalCatalogRoute(request, "products", { id, storeId: await resolveSelectedStoreId(request) });
  } catch (error) {
    return businessResponse(request, error);
  }
}

async function handlerPUT(request: Request, context: Context) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request, context);
  return legacyPUT(request, context);
}

async function handlerPATCH(request: Request, context: Context) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request, context);
  return legacyPATCH(request, context);
}

async function handlerDELETE(request: Request, context: Context) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request, context);
  return legacyDELETE(request, context);
}

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
export const PATCH = withProviderRoute(handlerPATCH);
export const DELETE = withProviderRoute(handlerDELETE);
