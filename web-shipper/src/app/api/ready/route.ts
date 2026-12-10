import { databaseReady } from "../../../../../packages/supabase-shared/src/readiness.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const ready = await databaseReady();
  return Response.json({status:ready ? "ready" : "unavailable", service:"web-shipper"}, {
    status:ready ? 200 : 503, headers:{"Cache-Control":"no-store"},
  });
}
