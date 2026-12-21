import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { requireCustomerIdentity } from "../../../../../backend/core/request-auth";
import { resolveStoreContext } from "../../../../../backend/core/store-context";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { loyaltyFacade } from "../../../../../backend/modules/loyalty/facades/loyalty.facade";

type AwardBody = {
  storeId?: string;
  orderId?: string;
  order_id?: string;
};

const handlerPOST = withSentry(async (request: Request) => {
  const identity=await requireCustomerIdentity(request);
  const body = (await request.json()) as AwardBody;

  const orderId = body.orderId?.trim() ?? body.order_id?.trim() ?? "";

  if (!orderId) {
    return NextResponse.json({ error: "orderId is required" }, { status: 400 });
  }

  const store=await resolveStoreContext(body.storeId,identity);
  const result = await loyaltyFacade.award({ orderId,userId:identity.userId,storeId:store.storeId });

  return NextResponse.json(result, { status: 200 });
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
