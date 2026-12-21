import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { getApiDocs } from "@/lib/openapi";

async function handlerGET() {
  if (process.env.ENABLE_API_DOCS !== "true") {
    return new Response("Not found", { status: 404 });
  }

  return Response.json(getApiDocs());
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
