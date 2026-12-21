import { withProviderRoute } from "../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { portalActor, managerStoreIds } from "../../../../backend/core/manager-scope";
import { createServiceRoleSupabaseClient } from "../../../../backend/core/supabase";
import { controlPlaneDb } from "../../../../backend/core/identity-db";
import { activeControlStores, extractAdminToken, portalTenantDb } from "../../../../backend/core/portal-tenant-db";
import { hasPermissionForUser } from "../../../../backend/core/authorization";
import { AppError } from "../../../../backend/core/errors";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safe = (input: string | null, max = 100) => input?.trim().slice(0, max) ?? "";
const allowedFields = new Set(["status", "name", "quantity_available", "quantity_reserved", "discount_value", "percentage", "product_id", "batch_id", "start_at", "end_at"]);
function redact(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => allowedFields.has(key)));
}
async function handlerGET(request: Request) {
  try {
    const actor = await portalActor(request);
    if (!(await hasPermissionForUser(actor.id, "audit.read"))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });
    }
    const query = new URL(request.url).searchParams;
    const page = Number(query.get("page") ?? "1");
    const pageSize = Number(query.get("size") ?? "20");
    if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return NextResponse.json({ error: "Phân trang không hợp lệ" }, { status: 400, headers });
    }
    const storeId = safe(query.get("storeId"));
    const actorId = safe(query.get("actorId"));
    if ((storeId && !uuid.test(storeId)) || (actorId && !uuid.test(actorId))) {
      return NextResponse.json({ error: "Bộ lọc UUID không hợp lệ" }, { status: 400, headers });
    }
    const from = safe(query.get("from"), 30);
    const to = safe(query.get("to"), 30);
    if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to)))) {
      return NextResponse.json({ error: "Ngày không hợp lệ" }, { status: 400, headers });
    }
    if (from && to && Date.parse(from) > Date.parse(to)) {
      return NextResponse.json({ error: "Ngày bắt đầu sau ngày kết thúc" }, { status: 400, headers });
    }
    const docker = selectBackend() === "docker-multitenant";
    let allowedStores: string[] | null = null;
    if (actor.role === "manager") {
      allowedStores = await managerStoreIds(actor.id);
      if (!allowedStores.length || (storeId && !allowedStores.includes(storeId))) {
        return NextResponse.json({ items: [], total: 0, page, pageSize }, { headers });
      }
    }
    const entity = safe(query.get("entity"), 70);
    const action = safe(query.get("action"), 100);
    const search = safe(query.get("search"), 70).replace(/[%,()\\]/g, "");

    type AuditRow = {
      id: string;
      store_id: string | null;
      actor_id: string | null;
      action: string;
      entity: string;
      entity_id: string | null;
      before_data: unknown;
      after_data: unknown;
      created_at: string;
    };
    let rows: AuditRow[] = [];
    let totalCount = 0;

    if (docker) {
      const targetStores = storeId
        ? [storeId]
        : allowedStores ?? (await activeControlStores()).map((s) => s.store_id);
      if (!targetStores.length) {
        return NextResponse.json({ items: [], total: 0, page, pageSize }, { headers });
      }
      const token = extractAdminToken(request);
      const singleStore = targetStores.length === 1;
      const results = await Promise.all(
        targetStores.map((s) => {
          let builder = portalTenantDb(token, s)
            .from("audit_logs")
            .select("id,store_id,actor_id,action,entity,entity_id,before_data,after_data,created_at", { count: "exact" })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false });
          if (entity) builder = builder.eq("entity", entity);
          if (action) builder = builder.ilike("action", `%${action.replace(/[%,()\\]/g, "")}%`);
          if (actorId) builder = builder.eq("actor_id", actorId);
          if (from) builder = builder.gte("created_at", new Date(from).toISOString());
          if (to) builder = builder.lte("created_at", new Date(to).toISOString());
          if (search) builder = builder.or(`action.ilike.%${search}%,entity.ilike.%${search}%`);
          return singleStore
            ? builder.range((page - 1) * pageSize, page * pageSize - 1)
            : builder.limit(page * pageSize);
        }),
      );
      if (results.some((r) => r.error)) {
        return NextResponse.json({ error: "Không thể đọc Audit Log" }, { status: 503, headers });
      }
      if (singleStore) {
        rows = (results[0].data ?? []) as AuditRow[];
        totalCount = results[0].count ?? 0;
      } else {
        const merged: AuditRow[] = [];
        for (const r of results) {
          totalCount += r.count ?? 0;
          merged.push(...((r.data ?? []) as AuditRow[]));
        }
        merged.sort(
          (a, b) =>
            (b.created_at ?? "").localeCompare(a.created_at ?? "") ||
            String(b.id).localeCompare(String(a.id)),
        );
        rows = merged.slice((page - 1) * pageSize, page * pageSize);
      }
    } else {
      const db = createServiceRoleSupabaseClient();
      let builder = db.from("audit_logs")
        .select("id,store_id,actor_id,action,entity,entity_id,before_data,after_data,created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      if (allowedStores) builder = builder.in("store_id", allowedStores);
      else if (storeId) builder = builder.eq("store_id", storeId);
      if (entity) builder = builder.eq("entity", entity);
      if (action) builder = builder.ilike("action", `%${action.replace(/[%,()\\]/g, "")}%`);
      if (actorId) builder = builder.eq("actor_id", actorId);
      if (from) builder = builder.gte("created_at", new Date(from).toISOString());
      if (to) builder = builder.lte("created_at", new Date(to).toISOString());
      if (search) builder = builder.or(`action.ilike.%${search}%,entity.ilike.%${search}%`);
      const { data, error, count } = await builder.range((page - 1) * pageSize, page * pageSize - 1);
      if (error) return NextResponse.json({ error: "Không thể đọc Audit Log" }, { status: 503, headers });
      rows = (data ?? []) as AuditRow[];
      totalCount = count ?? 0;
    }

    // The UI uses readable names/links. Never send passwords or full user profiles.
    const lookupDb = docker ? controlPlaneDb() : createServiceRoleSupabaseClient();
    const actors = [...new Set(rows.map(row => row.actor_id).filter((id): id is string => Boolean(id)))];
    const stores = [...new Set(rows.map(row => row.store_id).filter((id): id is string => Boolean(id)))];
    const [peopleResult, storeResult] = await Promise.all([
      actors.length ? lookupDb.from("users").select("user_id,name").in("user_id", actors) : Promise.resolve({ data: [], error: null }),
      stores.length ? lookupDb.from("stores").select("store_id,name").in("store_id", stores) : Promise.resolve({ data: [], error: null }),
    ]);
    const names = new Map((peopleResult.error ? [] : peopleResult.data ?? []).map(person => [person.user_id, person.name]));
    const storeNames = new Map((storeResult.error ? [] : storeResult.data ?? []).map(store => [store.store_id, store.name]));
    return NextResponse.json({
      items: rows.map((row) => ({ ...row, actor_name: row.actor_id ? names.get(row.actor_id) ?? "Tài khoản" : "Hệ thống",
        store_name: row.store_id ? storeNames.get(row.store_id) ?? "Cửa hàng" : "Nền tảng",
        before_data: redact(row.before_data), after_data: redact(row.after_data) })),
      total: totalCount, page, pageSize,
    }, { headers });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode, headers });
    }
    return NextResponse.json({ error: "Không có quyền hoặc không thể xác minh phiên" }, { status: 403, headers });
  }
}

export const GET = withProviderRoute(handlerGET);
