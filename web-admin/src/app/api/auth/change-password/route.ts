import { staffCookiePattern } from "@/lib/staff-surface";
import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AuthService } from "../../../../../backend/modules/auth/auth.service";
import { authFacade } from "../../../../../backend/modules/admin-auth/facades/auth.facade";
import { logger } from "@/lib/logger";

function readAccessToken(request: Request): string {
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice("bearer ".length).trim();
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookieMatch = cookieHeader.match(staffCookiePattern("auth"));
  return cookieMatch ? decodeURIComponent(cookieMatch[1]).trim() : "";
}

const handlerPOST = withSentry(async (request) => {
  const start = Date.now();
  let userId = "";

  const accessToken = readAccessToken(request);

  logger.info("Change password attempt");

  if (!accessToken) {
    logger.error("Change password failed - unauthorized (missing token)");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  };

  const currentPassword = body.currentPassword ?? "";
  const newPassword = body.newPassword ?? "";
  const confirmPassword = body.confirmPassword ?? "";

  const authService = new AuthService();
  const verifiedUser = await authService.verifySession(accessToken);

  userId = verifiedUser.id;

  logger.info("Change password verified session");

  const result = await authFacade.changePassword({
    userId,
    currentPassword,
    newPassword,
    confirmPassword,
  });

  logger.info("Change password success", {
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(result, { status: 200 });
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
