import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { controlPlaneDb } from "../../../../../backend/core/identity-db";
import { AppError } from "../../../../../backend/core/errors";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

/** Inspection only. Custom grants must not be confused with active legacy flags. */
async function handlerGET(request: Request) {
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403, headers });
    const db = controlPlaneDb();
    const [roles, permissions, bindings] = await Promise.all([
      db.from("roles").select("role_id,role_name,is_admin,is_manager,is_employee,is_customer,is_shipper").order("role_name"),
      db.from("permissions").select("id,key,description").order("key"),
      db.from("role_permissions").select("role_id,permission_id").limit(20000),
    ]);
    if (roles.error || permissions.error || bindings.error) {
      return Response.json({ error: "Chưa đọc được registry RBAC; kiểm tra migration 0019." }, { status: 503, headers });
    }
    return Response.json({ roles: roles.data ?? [], permissions: permissions.data ?? [], grants: bindings.data ?? [], transitional: true }, { headers });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ error: error.message }, { status: error.statusCode, headers });
    }
    return Response.json({ error: "Không thể xác minh phiên quản trị" }, { status: 401, headers });
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
