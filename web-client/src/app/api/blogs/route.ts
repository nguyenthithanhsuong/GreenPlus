import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { blogFacade } from "../../../../backend/modules/blogs/facades/blog.facade";
import { logger } from "@/lib/logger";

const handlerGET = withSentry(async () => {
  logger.info("List blogs attempt");

  const start = Date.now();

  const items = await blogFacade.listBlogs();

  logger.info("List blogs success", {
    duration_ms: Date.now() - start,
    count: items?.length ?? 0,
  });

  return NextResponse.json({ items }, { status: 200 });
});

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
