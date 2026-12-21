import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalCatalogRoute } from "../../../../../../packages/supabase-shared/src/canonical-catalog.mjs";
import { businessResponse } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveSelectedStoreId } from "../../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { categoryManagementFacade } from "../../../../../backend/modules/categories/facades/category-management.facade";
import { logger } from "@/lib/logger";

type Context = {
  params: Promise<{ categoryId: string }>;
};

const legacyPUT = withSentry(async (request: Request, context: Context) => {
  const { categoryId } = await context.params;
  const body = (await request.json()) as {
    name?: string;
    description?: string;
    imageUrl?: string;
  };

  logger.info("Update category attempt", { categoryId, name: body.name });
  const start = Date.now();

  const updated = await categoryManagementFacade.updateCategory({
    categoryId,
    name: body.name,
    description: body.description,
    imageUrl: body.imageUrl,
  });

  logger.info("Update category success", {
    categoryId,
    duration_ms: Date.now() - start,
  });
  return NextResponse.json(updated, { status: 200 });
});

const legacyDELETE = withSentry(async (request: Request, context: Context) => {
  const { categoryId } = await context.params;

  logger.info("Delete category attempt", { categoryId });
  const start = Date.now();

  await categoryManagementFacade.deleteCategory(categoryId);

  logger.info("Delete category success", {
    categoryId,
    duration_ms: Date.now() - start,
  });
  return NextResponse.json({ deleted: true }, { status: 200 });
});

async function dockerCatalog(request: Request, context: Context) {
  try {
    const id = (await context.params).categoryId;
    return await canonicalCatalogRoute(request, "categories", { id, storeId: await resolveSelectedStoreId(request) });
  } catch (error) {
    return businessResponse(request, error);
  }
}

async function handlerPUT(request: Request, context: Context) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request, context);
  return legacyPUT(request, context);
}

async function handlerDELETE(request: Request, context: Context) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request, context);
  return legacyDELETE(request, context);
}

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
export const DELETE = withProviderRoute(handlerDELETE);
