import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalCatalogRoute } from "../../../../../packages/supabase-shared/src/canonical-catalog.mjs";
import { businessResponse } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { resolveSelectedStoreId } from "../../../../backend/modules/delivery-tracking/canonical-delivery-api";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { categoryManagementFacade } from "../../../../backend/modules/categories/facades/category-management.facade";
import { logger } from "@/lib/logger";

const legacyGET = withSentry(async () => {
  logger.info("List categories attempt");

  const start = Date.now();
  const items = await categoryManagementFacade.listCategories();

  logger.info("List categories success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ items, total: items.length }, { status: 200 });
});

const legacyPOST = withSentry(async (request: Request) => {
  const body = (await request.json()) as {
    name?: string;
    description?: string;
    imageUrl?: string;
  };

  logger.info("Create category attempt", { name: body.name });

  const start = Date.now();
  const created = await categoryManagementFacade.createCategory({
    name: body.name ?? "",
    description: body.description,
    imageUrl: body.imageUrl,
  });

  logger.info("Create category success", {
    categoryId: created.category_id,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(created, { status: 201 });
});

async function dockerCatalog(request: Request) {
  try {
    return await canonicalCatalogRoute(request, "categories", { storeId: await resolveSelectedStoreId(request) });
  } catch (error) {
    return businessResponse(request, error);
  }
}

async function handlerGET(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request);
  return legacyGET(request, context);
}

async function handlerPOST(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return dockerCatalog(request);
  return legacyPOST(request, context);
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
