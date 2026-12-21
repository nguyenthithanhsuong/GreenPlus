import { portalActor } from "../../../../../backend/core/manager-scope";
import { aiServiceEndpoint, callAiService, isServerlessAiRuntime } from "../../../../../../packages/ai-core/ai-client.mjs";
import { aiDb } from "../../../../../backend/modules/ai-assist/db";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { activeControlStores, extractAdminToken, portalTenantDb } from "../../../../../backend/core/portal-tenant-db";
import { requirePlatformMembership } from "../../../../../backend/core/platform-membership";
import { AppError } from "../../../../../backend/core/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const reply = (status: string, message: string, http = 503) => Response.json({ status, message }, { status: http, headers });

/** Admin-only diagnostics: no credentials/URL or raw database errors are exposed. */
export async function GET(request: Request) {
  let actor;
  try {
    actor = await portalActor(request);
  } catch { return reply("unauthorized", "Chưa đăng nhập", 401); }
  if (actor.role !== "admin") return reply("forbidden", "Không có quyền", 403);
  try { await requirePlatformMembership(actor.id); }
  catch (error) {
    return error instanceof AppError && error.statusCode === 403
      ? reply("forbidden", "Không có quyền", 403)
      : reply("database_error", "Không thể xác minh quyền Platform Admin.");
  }

  let serverless: boolean;
  let endpoint: ReturnType<typeof aiServiceEndpoint> | null;
  try {
    serverless = isServerlessAiRuntime();
    endpoint = serverless ? null : aiServiceEndpoint();
  }
  catch { return reply("unconfigured", "Chưa có URL hoặc khóa AI server-to-server hợp lệ trong môi trường Web Admin."); }
  if (endpoint) try {
    const health = await fetch(new URL("health", endpoint.base), {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000), headers: endpoint.bridge,
    });
    void health.body?.cancel().catch(() => {});
    if (!health.ok) return reply("service_error", "AI container phản hồi lỗi health. Kiểm tra docker compose logs ai-assist.");
  } catch {
    return reply("unreachable", "Web Admin không thể kết nối AI container. Kiểm tra port 8100, Docker Compose và URL nội bộ.");
  }
  try {
    await callAiService("complaints", {
      store_id: "00000000-0000-4000-8000-000000000000",
      text: "Kiểm tra kết nối AI Assist",
    }, { timeoutMs: 6000 });
  } catch { return reply("rules_unavailable", "Không xác minh được phản hồi của bộ phân loại theo quy tắc."); }
  // The AI process may be healthy while Supabase-backed AI tables are unavailable.
  try {
    if (selectBackend() === "docker-multitenant") {
      const stores = await activeControlStores();
      if (stores.length === 0) return reply("database_error", "Cần một tenant hoạt động để kiểm tra dữ liệu AI.");
      const { error } = await portalTenantDb(extractAdminToken(request), stores[0].store_id)
        .from("ai_knowledge").select("id").limit(1);
      if (error) return reply("database_error", "AI service đã kết nối, nhưng không đọc được ai_knowledge. Kiểm tra migration 0016–0019 và Supabase service-role.");
    } else {
      const { error } = await aiDb().from("ai_knowledge").select("id").limit(1);
      if (error) return reply("database_error", "AI service đã kết nối, nhưng không đọc được ai_knowledge. Kiểm tra migration 0016–0019 và Supabase service-role.");
    }
  } catch {
    return reply("database_error", "AI service hoạt động, nhưng kết nối dữ liệu AI trong Supabase chưa sẵn sàng.");
  }
  return Response.json({
    status: "ready",
    runtime: serverless ? "serverless" : "fastapi",
    rulesReady: true,
    modelStatus: "unverified",
    message: "Đã xác minh dữ liệu AI và bộ phân loại theo quy tắc. Chưa xác minh suy luận mô hình.",
  }, { headers });
}
