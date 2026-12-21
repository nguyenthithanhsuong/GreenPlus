import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { databaseReady } from "../../../../../../packages/supabase-shared/src/readiness.mjs";
import { AppError } from "../../../../../backend/core/errors";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { dockerGatewayReadiness, fetchDockerGateway } from "../../../../../backend/core/docker-gateway.mjs";

export const runtime = "nodejs";
const COOKIE_NAME = "greenplus_admin_storage_view";
type Mode = "supabase" | "docker";

async function authorized(request: Request) {
  const actor = await portalActor(request);
  return actor.role === "admin";
}

export async function GET(request: Request) {
  return withProviderRoute(async(request: Request) => {
  try {
    if (!(await authorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const provider = selectBackend();
    const ready = await databaseReady();
    return NextResponse.json({
      provider, ready, checkedAt: new Date().toISOString(),
    }, { status: ready ? 200 : 503, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { const status=error instanceof AppError ? error.statusCode : 503; return NextResponse.json({ error: status === 401 ? "Phiên đăng nhập không hợp lệ" : status === 403 ? "Không có quyền" : "Không kiểm tra được kết nối Docker" }, { status }); }
  })(request);
}

export async function POST(request: Request) {
  return withProviderRoute(async(request: Request) => {
  try {
    if (process.env.GREENPLUS_TENANCY_DEMO !== "true" || selectBackend() !== "supabase-online")
      return NextResponse.json({ error: "Catalog lab is disabled" }, { status: 404 });
    if (!(await authorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const origin = request.headers.get("origin");
    if (origin !== new URL(request.url).origin)
      return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
    if (!(request.headers.get("content-type") ?? "").startsWith("application/json"))
      return NextResponse.json({ error: "JSON required" }, { status: 415 });
    if (Number(request.headers.get("content-length") || 0) > 1024)
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    const payload: unknown = await request.json();
    const mode = (payload && typeof payload === "object" && "mode" in payload)
      ? (payload as { mode?: unknown }).mode : null;
    if (mode !== "supabase" && mode !== "docker")
      return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
    if (mode === "docker") {
      // No optimistic cookie: a configured but unreachable backend is NOT switchable.
      const state = await dockerGatewayReadiness();
      if (!state.ready) return NextResponse.json({ error: state.reason ?? "Docker backend is not ready" }, { status: 503 });
      const verified = await fetchDockerGateway("/catalog/versions");
      const rows = (verified.data as {items?: {database_key:string;schema_name:string;verified_version:string}[]})?.items;
      const required = [["shared","public"],["shared","pro_a"],["shared","pro_b"],["enterprise_a","public"],["enterprise_b","public"]];
      if(!verified.ok || !Array.isArray(rows) || required.some(([db,schema])=>!rows.some(row=>row.database_key===db&&row.schema_name===schema&&row.verified_version==="005+RLS"))) return NextResponse.json({error:"Docker schema verification pending"},{status:503});
    }
    const response = NextResponse.json({ mode, scope: "admin-sandbox-only" }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(COOKIE_NAME, mode, {
      httpOnly: true, secure: new URL(request.url).protocol === "https:",
      sameSite: "strict", path: "/", maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) { const status=error instanceof AppError ? error.statusCode : 503; return NextResponse.json({ error: status === 401 ? "Phiên đăng nhập không hợp lệ" : status === 403 ? "Không có quyền" : "Không thể cập nhật chế độ Catalog demo" }, { status }); }
  })(request);
}

export const dynamic = "force-dynamic";
