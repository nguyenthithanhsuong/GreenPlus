import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { authFacade } from "../../../../../backend/modules/customer-auth/facades/auth.facade";
import {
  assertCustomerId,
  requireCustomerIdentity,
} from "../../../../../backend/core/request-auth";
import { logger } from "@/lib/logger";

const handlerPUT = withSentry(async (request: Request) => {
  const identity = await requireCustomerIdentity(request);
  const body = (await request.json()) as {
    userId?: string;
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  };

  const userId = assertCustomerId(body.userId, identity.userId);

  logger.info("Change password attempt");

  const start = Date.now();

  const data = await authFacade.changePassword({
    userId,
    currentPassword: body.currentPassword ?? "",
    newPassword: body.newPassword ?? "",
    confirmPassword: body.confirmPassword ?? "",
  });

  logger.info("Change password success", {
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(data, { status: 200 });
});

export const dynamic = "force-dynamic";

export const PUT = withProviderRoute(handlerPUT);
