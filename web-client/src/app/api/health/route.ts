export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok", service: "web-client" }, {
    headers: { "Cache-Control": "no-store" },
  });
}
