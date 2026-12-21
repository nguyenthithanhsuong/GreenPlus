import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { backendReadiness } from "../../../../../packages/supabase-shared/src/readiness.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handlerGET() {
  const { provider, ready } = await backendReadiness();
  return Response.json({status:ready ? "ready" : "unavailable", service:"web-manager", provider}, {
    status:ready ? 200 : 503, headers:{"Cache-Control":"no-store"},
  });
}

export const GET = withProviderRoute(handlerGET);
