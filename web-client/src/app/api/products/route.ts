import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../backend/core/errors";
import { productFacade } from "../../../../backend/modules/products/facades/product.facade";
import {
  ProductSort,
  SearchCriteria,
} from "../../../../backend/modules/products/product.types";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../backend/core/store-context";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalCatalogClient } from "../../../../../packages/supabase-shared/src/canonical-client.mjs";

const VALID_SORTS: ProductSort[] = ["newest", "price_asc", "price_desc"];

function parseNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseSort(value: string | null): ProductSort | undefined {
  if (!value) {
    return undefined;
  }

  return VALID_SORTS.includes(value as ProductSort)
    ? (value as ProductSort)
    : undefined;
}

function catalogErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return undefined;
  }
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && status >= 400 && status <= 599
    ? status
    : undefined;
}

const handlerGET = withSentry(async (request: Request) => {
  const start = Date.now();
  let userContext = {
    keyword: "",
    categoryId: "",
    certification: "",
  };

  try {
    const { searchParams } = new URL(request.url);
    const store = await resolveStoreContext(searchParams.get("storeId"));

    const keyword = searchParams.get("keyword");
    const categoryId = searchParams.get("categoryId") ?? undefined;
    const certification = searchParams.get("certification") ?? undefined;
    const minPrice = parseNumber(searchParams.get("minPrice"));
    const maxPrice = parseNumber(searchParams.get("maxPrice"));
    const page = parseNumber(searchParams.get("page")) ?? 1;
    const limit = parseNumber(searchParams.get("limit")) ?? 20;
    const sort = parseSort(searchParams.get("sort")) ?? "newest";

    userContext = {
      keyword: keyword ?? "",
      categoryId: categoryId ?? "",
      certification: certification ?? "",
    };

    logger.info("Product search/browse attempt", {
      ...userContext,
      page,
      limit,
      sort,
      minPrice,
      maxPrice,
    });

    const hasSearchIntent =
      keyword !== null ||
      categoryId !== undefined ||
      certification !== undefined ||
      minPrice !== undefined ||
      maxPrice !== undefined;

    let result;

    if (!hasSearchIntent) {
      logger.info("Browsing products (no search intent detected)", {
        page,
        limit,
        sort,
      });

      if (selectBackend() === "docker-multitenant") {
        try {
          result = await createCanonicalCatalogClient({ storeId: store.storeId })(
            "products",
            { query: { page, limit, sort } },
          );
        } catch (error) {
          return NextResponse.json(
            { error: "Không thể tải danh sách sản phẩm Docker." },
            { status: catalogErrorStatus(error) ?? 503 },
          );
        }
        return NextResponse.json(result, { status: 200 });
      }

      result = await productFacade.browseProducts(
        page,
        store.storeId,
        sort,
        limit,
      );

      logger.info("Browse products success", {
        duration_ms: Date.now() - start,
      });

      return NextResponse.json(result, { status: 200 });
    }

    const criteria: SearchCriteria = {
      keyword: keyword ?? undefined,
      categoryId,
      certification,
      minPrice,
      maxPrice,
      page,
      limit,
      sort,
    };

    logger.info("Searching products with criteria", {
      criteria,
    });

    if (selectBackend() === "docker-multitenant") {
      if (keyword !== null && !keyword.trim() && !categoryId && !certification &&
          minPrice === undefined && maxPrice === undefined) {
        return NextResponse.json(
          { error: "Keyword must contain at least one character" },
          { status: 400 },
        );
      }
      try {
        result = await createCanonicalCatalogClient({ storeId: store.storeId })(
          "products",
          { query: criteria },
        );
      } catch (error) {
        return NextResponse.json(
          { error: "Không thể tìm kiếm sản phẩm Docker." },
          { status: catalogErrorStatus(error) ?? 503 },
        );
      }
      return NextResponse.json(result, { status: 200 });
    }

    result = await productFacade.searchProducts(criteria, store.storeId);

    logger.info("Product search success", {
      resultCount: Array.isArray(result?.items)
        ? result.items.length
        : undefined,
      duration_ms: Date.now() - start,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      logger.error("Product search failed (AppError)", {
        ...userContext,
        message: error.message,
        status: error.statusCode,
        duration_ms: Date.now() - start,
      });

      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    throw error;
  }
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
