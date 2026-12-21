import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalAction } from "../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { businessResponse } from "../../../../../packages/supabase-shared/src/business-api.mjs";
import { cartFacade } from "../../../../backend/modules/cart/facades/cart.facade";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";
import { resolveStoreContext } from "../../../../backend/core/store-context";

type CartMutationBody = {
  userId?: string;
  user_id?: string;
  productId?: string;
  product_id?: string;
  quantity?: number;
  storeId?: string;
};

async function dockerCart(
  request: Request,
  storeId: string,
  payload: Record<string, unknown>,
) {
  try {
    const result = await canonicalAction(request, "client", storeId)(
      "client-cart",
      payload,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return businessResponse(request, error);
  }
}

const handlerGET = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const { searchParams } = new URL(request.url);
  const store = await resolveStoreContext(
    searchParams.get("storeId"),
    identity,
  );

  const userId = assertCustomerId(
    searchParams.get("userId") ?? searchParams.get("user_id") ?? undefined,
    identity.userId,
  );

  logger.info("Get cart attempt", { userId });

  if (!userId) {
    logger.error("Get cart failed - missing userId", { userId });

    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }

  if (selectBackend() === "docker-multitenant") {
    return dockerCart(request, store.storeId, { action: "read" });
  }

  const start = Date.now();

  const cart = await cartFacade.getCart(userId, store.storeId);

  logger.info("Get cart success", {
    userId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(cart, { status: 200 });
});

const handlerPOST = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const body = (await request.json()) as CartMutationBody;
  const store = await resolveStoreContext(body.storeId, identity);

  const userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

  const productId = body.productId?.trim() ?? body.product_id?.trim() ?? "";

  const quantity = Number(body.quantity);

  logger.info("Add cart item attempt", {
    userId,
    productId,
    quantity,
  });

  if (!userId || !productId || Number.isNaN(quantity)) {
    logger.error("Add cart item failed - invalid input", {
      userId,
      productId,
      quantity,
    });

    return NextResponse.json(
      {
        error: "userId, productId and quantity are required",
      },
      { status: 400 },
    );
  }

  if (selectBackend() === "docker-multitenant") {
    return dockerCart(request, store.storeId, {
      action: "add",
      productId,
      quantity,
    });
  }

  const start = Date.now();

  const cart = await cartFacade.addItem(
    userId,
    productId,
    quantity,
    store.storeId,
  );

  logger.info("Add cart item success", {
    userId,
    productId,
    quantity,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(cart, { status: 200 });
});

const handlerPUT = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const body = (await request.json()) as CartMutationBody;
  const store = await resolveStoreContext(body.storeId, identity);

  const userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

  const productId = body.productId?.trim() ?? body.product_id?.trim() ?? "";

  const quantity = Number(body.quantity);

  logger.info("Update cart item quantity attempt", {
    userId,
    productId,
    quantity,
  });

  if (!userId || !productId || Number.isNaN(quantity)) {
    logger.error("Update cart item failed - invalid input", {
      userId,
      productId,
      quantity,
    });

    return NextResponse.json(
      {
        error: "userId, productId and quantity are required",
      },
      { status: 400 },
    );
  }

  if (selectBackend() === "docker-multitenant") {
    return dockerCart(request, store.storeId, {
      action: "set",
      productId,
      quantity,
    });
  }

  const start = Date.now();

  const cart = await cartFacade.updateItemQuantity(
    userId,
    productId,
    quantity,
    store.storeId,
  );

  logger.info("Update cart item success", {
    userId,
    productId,
    quantity,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(cart, { status: 200 });
});

const handlerDELETE = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const body = (await request.json()) as CartMutationBody;
  const store = await resolveStoreContext(body.storeId, identity);

  const userId = assertCustomerId(body.userId ?? body.user_id, identity.userId);

  const productId = body.productId?.trim() ?? body.product_id?.trim() ?? "";

  logger.info("Remove cart item attempt", {
    userId,
    productId,
  });

  if (!userId || !productId) {
    logger.error("Remove cart item failed - missing identifiers", {
      userId,
      productId,
    });

    return NextResponse.json(
      { error: "userId and productId are required" },
      { status: 400 },
    );
  }

  if (selectBackend() === "docker-multitenant") {
    return dockerCart(request, store.storeId, { action: "remove", productId });
  }

  const start = Date.now();

  const cart = await cartFacade.removeItem(userId, productId, store.storeId);

  logger.info("Remove cart item success", {
    userId,
    productId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(cart, { status: 200 });
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
export const PUT = withProviderRoute(handlerPUT);
export const DELETE = withProviderRoute(handlerDELETE);
