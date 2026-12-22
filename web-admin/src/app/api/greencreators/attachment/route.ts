import { staffCookiePattern } from "@/lib/staff-surface";
import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";

import { NextResponse } from "next/server";

import { AuthService } from "../../../../../backend/modules/auth/auth.service";
import { greenCreatorContentFacade } from "../../../../../backend/modules/greencreators/facade/greencreator-content.facade";
import { AppError } from "../../../../../backend/core/errors";
import { logger } from "@/lib/logger";

function readAccessToken(request: Request): string {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice("bearer ".length).trim()
    : "";

  if (bearerToken) {
    return bearerToken;
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookieMatch = cookieHeader.match(staffCookiePattern("auth"));

  return cookieMatch ? decodeURIComponent(cookieMatch[1]).trim() : "";
}

function ensureAdminOrManager(role: string): void {
  const normalized = (role ?? "").toLowerCase();

  if (normalized.includes("admin") || normalized.includes("manager")) {
    return;
  }

  throw new AppError("Forbidden", 403);
}

const handlerPOST = withSentry(async (request) => {
  const accessToken = readAccessToken(request);

  if (!accessToken) {
    logger.warn("Upload attachment failed - unauthorized");

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authService = new AuthService();
  const verified = await authService.verifySession(accessToken);

  ensureAdminOrManager(verified.role);

  const formData = await request.formData();

  const postIdRaw = formData.get("postId");
  const postId = typeof postIdRaw === "string" ? postIdRaw.trim() : "";

  const filesFromList = formData
    .getAll("files")
    .filter((value): value is File => value instanceof File);

  const singleFile = formData.get("file");

  const files = filesFromList.length
    ? filesFromList
    : singleFile instanceof File
      ? [singleFile]
      : [];

  logger.info("Upload attachment attempt", {
    postId,
    fileCount: files.length,
    userId: verified.id,
  });

  if (!postId) {
    logger.error("Upload attachment failed - missing postId");

    return NextResponse.json({ error: "postId is required" }, { status: 400 });
  }

  if (!files.length) {
    logger.error("Upload attachment failed - missing files", {
      postId,
    });

    return NextResponse.json({ error: "files are required" }, { status: 400 });
  }

  const start = Date.now();

  const result = await greenCreatorContentFacade.uploadAttachment({
    userId: verified.id,
    postId,
    files,
    replaceExisting: true,
  });

  logger.info("Upload attachment success", {
    postId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(
    {
      items: result.items,
      mediaUrls: result.mediaUrls,
    },
    { status: 201 },
  );
});

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
