import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { categoryFacade } from "../../../../backend/modules/categories/facades/category.facade";
import { CategorySort } from "../../../../backend/modules/categories/category.types";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../backend/core/store-context";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalCatalogClient } from "../../../../../packages/supabase-shared/src/canonical-client.mjs";

const ALLOWED_SORT: CategorySort[] = ["name_asc", "name_desc", "newest"];

function parseSort(value: string | null): CategorySort {
  if (!value) {
    return "name_asc";
  }

  if (ALLOWED_SORT.includes(value as CategorySort)) {
    return value as CategorySort;
  }

  return "name_asc";
}

const handlerGET = withSentry(async (request: Request) => {
  let sort: CategorySort = "name_asc";

  const { searchParams } = new URL(request.url);
  sort = parseSort(searchParams.get("sort"));
  const store = await resolveStoreContext(searchParams.get("storeId"));

  logger.info("Browse categories attempt", { sort });

  const start = Date.now();

  if (selectBackend() === "docker-multitenant") {
    try {
      const result = await createCanonicalCatalogClient({ storeId: store.storeId })(
        "categories",
        { query: { sort } },
      );
      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      const status =
        typeof error === "object" && error !== null && "status" in error &&
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : 503;
      return NextResponse.json(
        { error: "Không thể tải danh mục Docker." },
        { status },
      );
    }
  }

  const result = await categoryFacade.browseCategories(sort, store.storeId);

  logger.info("Browse categories success", {
    sort,
    duration_ms: Date.now() - start,
    count: result?.items?.length ?? 0,
  });

  return NextResponse.json(result, { status: 200 });
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
