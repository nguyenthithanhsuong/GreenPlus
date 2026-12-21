import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { authFacade } from "../../../../../backend/modules/customer-auth/facades/auth.facade";
import { logger } from "@/lib/logger";

const handlerPOST = withSentry(async (request: Request) => {
  const body = (await request.json()) as {
    name?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  };

  const email = body.email ?? "";

  logger.info("Register attempt", {
    email,
    name: body.name ?? "",
  });

  const start = Date.now();

  const data = await authFacade.register({
    name: body.name ?? "",
    email,
    password: body.password ?? "",
    confirmPassword: body.confirmPassword ?? "",
  });

  logger.info("Register success", {
    email,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(data, { status: 201 });
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
