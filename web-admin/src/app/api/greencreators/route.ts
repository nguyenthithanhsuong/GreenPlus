import { staffCookiePattern } from "@/lib/staff-surface";
import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../backend/core/errors";
import { AuthService } from "../../../../backend/modules/auth/auth.service";
import { greenCreatorContentFacade } from "../../../../backend/modules/greencreators/facade/greencreator-content.facade";
import { activePortalContext, runPortalStore } from "../../../../backend/core/tenant-store";
import { activeControlStores } from "../../../../backend/core/portal-tenant-db";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { logger } from "@/lib/logger";

type CreateGreenCreatorPostBody = {
  title?: string;
  content?: string;
  type?: "blog" | "video" | "community";
};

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

const handlerGET = withSentry(async () => {
  logger.info("List GreenCreator posts attempt");

  const start = Date.now();

  let items;
  const portal = activePortalContext();
  if (selectBackend() === "docker-multitenant" && portal?.isPlatformAdmin && !portal.storeId) {
    const stores = await activeControlStores();
    const perStore = await Promise.all(
      stores.map((s) => runPortalStore(s.store_id, () => greenCreatorContentFacade.listPosts())),
    );
    items = perStore
      .flat()
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  } else {
    items = await greenCreatorContentFacade.listPosts();
  }

  logger.info("List GreenCreator posts success", {
    count: items.length,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(
    {
      items,
      total: items.length,
    },
    { status: 200 },
  );
});

const handlerPOST = withSentry(async (request: Request) => {
  const accessToken = readAccessToken(request);

  if (!accessToken) {
    logger.warn("Create GreenCreator post failed - unauthorized");

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authService = new AuthService();
  const verified = await authService.verifySession(accessToken);

  ensureAdminOrManager(verified.role);

  const body = (await request.json()) as CreateGreenCreatorPostBody;

  logger.info("Create GreenCreator post attempt", {
    userId: verified.id,
    type: body.type,
  });

  const start = Date.now();

  const created = await greenCreatorContentFacade.createPost({
    userId: verified.id,
    title: body.title,
    content: body.content ?? "",
    type: body.type,
  });

  logger.info("Create GreenCreator post success", {
    postId: created.post_id,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(created, { status: 201 });
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
export const POST = withProviderRoute(handlerPOST);
