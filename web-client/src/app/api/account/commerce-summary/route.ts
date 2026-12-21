import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { withSentry } from "@/lib/with-sentry";
import { assertCustomerId, requireCustomerIdentity } from "../../../../../backend/core/request-auth";
import { readCustomerCommerceSummary } from "../../../../../backend/modules/commerce-summary/summary.repository";
import { AppError } from "../../../../../backend/core/errors";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };

const handlerGET = withSentry(async (request: Request) => {
  try {
    const identity = await requireCustomerIdentity(request);
    const params = new URL(request.url).searchParams;
    const userId = assertCustomerId(params.get("userId") ?? params.get("user_id") ?? undefined, identity.userId);
    const summary = await readCustomerCommerceSummary(userId, request.signal);
    return NextResponse.json(summary, { headers });
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode, headers });
    }
    throw error;
  }
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
