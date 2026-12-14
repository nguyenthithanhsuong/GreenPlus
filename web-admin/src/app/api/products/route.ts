import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalCatalogRoute } from "../../../../../packages/supabase-shared/src/canonical-catalog.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { ProductService } from "../../../../backend/modules/products/product.service";
import { AuthService } from "../../../../backend/modules/auth/auth.service";
import { requirePermissionForUser } from "../../../../backend/core/authorization";
import { logger } from "@/lib/logger";

function readAccessToken(request: Request): string {
  const authHeader = request.headers.get("authorization") ?? "";

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice("bearer ".length).trim();
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookieMatch = cookieHeader.match(/(?:^|;\s*)gp_admin_auth=([^;]+)/);

  return cookieMatch ? decodeURIComponent(cookieMatch[1]).trim() : "";
}

const legacyGET = withSentry(async () => {
  logger.info("List products attempt");

  const start = Date.now();

  const service = new ProductService();
  const items = await service.listProducts();

  logger.info("List products success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(
    {
      items,
      total: items.length,
    },
    { status: 200 },
  );
});

const legacyPOST = withSentry(async (request: Request) => {
  const accessToken = readAccessToken(request);

  if (!accessToken) {
    logger.warn("Create product failed - unauthorized");

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authService = new AuthService();
  const verified = await authService.verifySession(accessToken);

  await requirePermissionForUser(verified.id, "products.create");

  const body = (await request.json()) as {
    categoryId?: string | null;
    name?: string;
    description?: string;
    unit?: string;
    imageUrl?: string;
    nutrition?: string;
    status?: "active" | "inactive";
  };

  logger.info("Create product attempt", {
    name: body.name,
    userId: verified.id,
  });

  const start = Date.now();

  const service = new ProductService();

  const created = await service.createProduct({
    categoryId: body.categoryId,
    name: body.name ?? "",
    description: body.description,
    unit: body.unit ?? "",
    imageUrl: body.imageUrl,
    nutrition: body.nutrition,
    status: body.status,
  });

  logger.info("Create product success", {
    productId: created.product_id,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(created, {
    status: 201,
  });
});

export async function GET(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return canonicalCatalogRoute(request, "products");
  return legacyGET(request, context);
}

export async function POST(request: Request, context: { params: Promise<Record<string, string>> }) {
  if (selectBackend() === "docker-multitenant") return canonicalCatalogRoute(request, "products");
  return legacyPOST(request, context);
}
