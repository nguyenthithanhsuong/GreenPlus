import { staffCookiePattern } from "@/lib/staff-surface";
import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../../backend/core/errors";
import { AuthService } from "../../../../../backend/modules/auth/auth.service";
import { greenCreatorContentFacade } from "../../../../../backend/modules/greencreators/facade/greencreator-content.facade";
import { activePortalContext, runPortalStore } from "../../../../../backend/core/tenant-store";
import { activeControlStores } from "../../../../../backend/core/portal-tenant-db";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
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

async function withPostStore<T>(postId: string, fn: () => Promise<T>): Promise<T> {
  const portal = activePortalContext();
  if (selectBackend() === "docker-multitenant" && portal?.isPlatformAdmin && !portal.storeId) {
    const stores = await activeControlStores();
    for (const s of stores) {
      const found = await runPortalStore(s.store_id, async () => {
        const posts = await greenCreatorContentFacade.listPosts();
        return posts.some((p) => p.post_id === postId);
      });
      if (found) {
        return runPortalStore(s.store_id, fn);
      }
    }
    throw new AppError("Post not found", 404);
  }
  return fn();
}

type Context = {
  params: Promise<{
    postId: string;
  }>;
};

const handlerPATCH = withSentry(async (request: Request, context: Context) => {
  const { postId } = await context.params;

  const accessToken = readAccessToken(request);

  if (!accessToken) {
    logger.warn("Update post status failed - unauthorized");

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authService = new AuthService();
  const verified = await authService.verifySession(accessToken);

  ensureAdminOrManager(verified.role);

  const body = (await request.json()) as {
    status?: "pending" | "approved" | "rejected";
  };

  logger.info("Update post status attempt", {
    postId,
    status: body.status,
  });

  const start = Date.now();

  const updated = await withPostStore(postId, () =>
    greenCreatorContentFacade.changeStatus(
      postId,
      body.status ?? "pending",
    ),
  );

  logger.info("Update post status success", {
    postId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json(updated, { status: 200 });
});

const handlerDELETE = withSentry(async (request: Request, context: Context) => {
  const { postId } = await context.params;

  const accessToken = readAccessToken(request);

  if (!accessToken) {
    logger.warn("Delete post failed - unauthorized");

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authService = new AuthService();
  const verified = await authService.verifySession(accessToken);

  ensureAdminOrManager(verified.role);

  const body = (await request
    .json()
    .catch((): { force?: boolean } => ({}))) as { force?: boolean };

  logger.info("Delete post attempt", {
    postId,
    force: Boolean(body.force),
  });

  const start = Date.now();

  await withPostStore(postId, () =>
    greenCreatorContentFacade.deletePost(postId, Boolean(body.force)),
  );

  logger.info("Delete post success", {
    postId,
    duration_ms: Date.now() - start,
  });

  return NextResponse.json({ deleted: true }, { status: 200 });
});

export const dynamic = "force-dynamic";

export const PATCH = withProviderRoute(handlerPATCH);
export const DELETE = withProviderRoute(handlerDELETE);
