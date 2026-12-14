import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalCatalogRoute } from "../../../../../packages/supabase-shared/src/canonical-catalog.mjs";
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

export async function GET(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return canonicalCatalogRoute(request, "categories");
  return legacyGET(request, context);
}

export async function POST(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return canonicalCatalogRoute(request, "categories");
  return legacyPOST(request, context);
}
