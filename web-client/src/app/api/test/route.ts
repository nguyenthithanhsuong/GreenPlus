import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
// Development-only smoke endpoint. Do not expose debug endpoints in production.
async function handlerGET() {
  if (process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
