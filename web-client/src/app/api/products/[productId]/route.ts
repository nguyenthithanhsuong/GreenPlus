import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../../backend/core/errors";
import { productFacade } from "../../../../../backend/modules/products/facades/product.facade";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalCatalogClient } from "../../../../../../packages/supabase-shared/src/canonical-client.mjs";

type Context = {
  params: Promise<{
    productId: string;
  }>;
};

const handlerGET = withSentry(async (request: Request, context: Context) => {
  try {
    const { productId } = await context.params;
    const store = await resolveStoreContext(
      new URL(request.url).searchParams.get("storeId"),
    );

    if (selectBackend() === "docker-multitenant") {
      try {
        const detail = await createCanonicalCatalogClient({ storeId: store.storeId })(
          "product",
          { id: productId },
        );
        return NextResponse.json(detail, { status: 200 });
      } catch (error) {
        const status =
          typeof error === "object" && error !== null && "status" in error &&
          typeof (error as { status?: unknown }).status === "number"
            ? (error as { status: number }).status
            : 503;
        return NextResponse.json(
          { error: status === 404 ? "Product not found" : "Không thể tải chi tiết sản phẩm Docker." },
          { status },
        );
      }
    }

    const detail = await productFacade.getProductDetail(
      productId,
      store.storeId,
    );
    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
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
