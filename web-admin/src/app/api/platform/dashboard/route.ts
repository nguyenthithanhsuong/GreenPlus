import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { NextResponse } from "next/server";
import { resolveTenantScope } from "../../../../../backend/core/tenant-request";
import { createServiceRoleSupabaseClient } from "../../../../../backend/core/supabase";
import { controlPlaneDb } from "../../../../../backend/core/identity-db";
import { activeControlStores, extractAdminToken, portalTenantDb } from "../../../../../backend/core/portal-tenant-db";
import { AppError } from "../../../../../backend/core/errors";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";

export const runtime = "nodejs";
const formatMonth = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const count = async (
  db: ReturnType<typeof createServiceRoleSupabaseClient>,
  table: string,
  filter?: { status: string },
) => {
  let query = db
    .from(table)
    .select("*", { count: "exact", head: true });
  if (filter) query = query.eq("status", filter.status);
  const result = await query;
  if (result.error) throw new Error(`Failed ${table} count`);
  return result.count ?? 0;
};
async function handlerGET(request: Request) {
  try {
    // A null tenant scope is reserved for an authenticated platform admin.
    const scope = await resolveTenantScope(request);
    if (scope)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const now = new Date();
    const monthStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      1,
    ).toISOString();
    const prevStart = new Date(
      now.getFullYear(),
      now.getMonth() - 1,
      1,
    ).toISOString();
    const sixStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    type Order = {
      user_id: string | null;
      total_amount: number | null;
      order_date: string | null;
      created_at: string | null;
    };
    type PendingSupplier = {
      supplier_id: string;
      name: string;
      certificate: string | null;
      created_at: string | null;
    };
    type PendingPost = {
      post_id: string;
      title: string;
      content: string;
      type: string;
      created_at: string | null;
      users?: { name?: string | null } | { name?: string | null }[] | null;
    };

    let users = 0;
    let usersMonthCount = 0;
    let usersLastCount = 0;
    let pendingSuppliers: PendingSupplier[] = [];
    let supplierTotal = 0;
    let complaints = 0;
    let pendingPosts: PendingPost[] = [];
    const orders: Order[] = [];
    let partial = false;

    if (selectBackend() === "docker-multitenant") {
      const idDb = controlPlaneDb();
      const [uTotal, uMonth, uLast, stores] = await Promise.all([
        count(idDb as unknown as ReturnType<typeof createServiceRoleSupabaseClient>, "users"),
        idDb
          .from("users")
          .select("*", { count: "exact", head: true })
          .gte("created_at", monthStart),
        idDb
          .from("users")
          .select("*", { count: "exact", head: true })
          .gte("created_at", prevStart)
          .lt("created_at", monthStart),
        activeControlStores(),
      ]);
      if (uMonth.error || uLast.error) {
        throw new Error("Could not load global user metrics");
      }
      users = uTotal;
      usersMonthCount = uMonth.count ?? 0;
      usersLastCount = uLast.count ?? 0;
      const token = extractAdminToken(request);
      const perStore = await Promise.all(
        stores.map(async (store) => {
          const tenantDb = portalTenantDb(token, store.store_id);
          const [supRes, supCount, compCount, postRes] = await Promise.all([
            tenantDb
              .from("suppliers")
              .select("supplier_id,name,certificate,created_at")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
              .limit(5),
            count(tenantDb as unknown as ReturnType<typeof createServiceRoleSupabaseClient>, "suppliers", { status: "pending" }),
            count(tenantDb as unknown as ReturnType<typeof createServiceRoleSupabaseClient>, "complaints", { status: "pending" }),
            tenantDb
              .from("posts")
              .select("post_id,title,content,type,created_at,users(name)")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
              .limit(5),
          ]);
          if (supRes.error || postRes.error) {
            throw new Error("Could not load global metrics");
          }
          const storeOrders: Order[] = [];
          let storePartial = false;
          for (let offset = 0; offset < 10000; offset += 1000) {
            const { data, error } = await tenantDb
              .from("orders")
              .select("user_id,total_amount,order_date,created_at")
              .range(offset, offset + 999);
            if (error) throw new Error("Could not load global revenue");
            const chunk = (data ?? []) as Order[];
            storeOrders.push(...chunk);
            if (chunk.length < 1000) break;
            if (offset === 9000) storePartial = true;
          }
          return {
            suppliers: (supRes.data ?? []) as PendingSupplier[],
            supCount,
            compCount,
            posts: (postRes.data ?? []) as PendingPost[],
            storeOrders,
            storePartial,
          };
        }),
      );
      for (const s of perStore) {
        pendingSuppliers.push(...s.suppliers);
        supplierTotal += s.supCount;
        complaints += s.compCount;
        pendingPosts.push(...s.posts);
        orders.push(...s.storeOrders);
        if (s.storePartial) partial = true;
      }
      pendingSuppliers = pendingSuppliers
        .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
        .slice(0, 5);
      pendingPosts = pendingPosts
        .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
        .slice(0, 5);
    } else {
      const db = createServiceRoleSupabaseClient();
      const [
        uTotal,
        usersMonth,
        usersLast,
        suppliers,
        supTotal,
        compTotal,
        posts,
      ] = await Promise.all([
        count(db, "users"),
        db
          .from("users")
          .select("*", { count: "exact", head: true })
          .gte("created_at", monthStart),
        db
          .from("users")
          .select("*", { count: "exact", head: true })
          .gte("created_at", prevStart)
          .lt("created_at", monthStart),
        db
          .from("suppliers")
          .select("supplier_id,name,certificate,created_at")
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(5),
        count(db, "suppliers", { status: "pending" }),
        count(db, "complaints", { status: "pending" }),
        db
          .from("posts")
          .select("post_id,title,content,type,created_at,users(name)")
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(5),
      ]);
      if (usersMonth.error || usersLast.error || suppliers.error || posts.error)
        throw new Error("Could not load global metrics");
      users = uTotal;
      usersMonthCount = usersMonth.count ?? 0;
      usersLastCount = usersLast.count ?? 0;
      pendingSuppliers = (suppliers.data ?? []) as PendingSupplier[];
      supplierTotal = supTotal;
      complaints = compTotal;
      pendingPosts = (posts.data ?? []) as PendingPost[];
      for (let offset = 0; offset < 10000; offset += 1000) {
        const { data, error } = await db
          .from("orders")
          .select("user_id,total_amount,order_date,created_at")
          .range(offset, offset + 999);
        if (error) throw new Error("Could not load global revenue");
        const chunk = (data ?? []) as Order[];
        orders.push(...chunk);
        if (chunk.length < 1000) break;
        if (offset === 9000) partial = true;
      }
    }
    const six = Array.from({ length: 6 }, (_, i) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
      return {
        key: formatMonth(date),
        label: date.toLocaleDateString("vi-VN", {
          month: "2-digit",
          year: "2-digit",
        }),
        revenue: 0,
        orders: 0,
      };
    });
    const customerSpend = new Map<string, { amount: number; orders: number }>();
    let totalRevenue = 0,
      thisRevenue = 0,
      lastRevenue = 0;
    for (const order of orders) {
      const amount = Number(order.total_amount ?? 0);
      totalRevenue += amount;
      const dateValue = order.order_date ?? order.created_at;
      const date = dateValue ? new Date(dateValue) : null;
      if (date && Number.isFinite(date.getTime())) {
        if (date >= new Date(monthStart)) thisRevenue += amount;
        else if (date >= new Date(prevStart)) lastRevenue += amount;
        if (date >= sixStart) {
          const bucket = six.find((item) => item.key === formatMonth(date));
          if (bucket) {
            bucket.revenue += amount;
            bucket.orders++;
          }
        }
      }
      if (order.user_id) {
        const customer = customerSpend.get(order.user_id) ?? {
          amount: 0,
          orders: 0,
        };
        customer.amount += amount;
        customer.orders++;
        customerSpend.set(order.user_id, customer);
      }
    }
    const sorted = [...customerSpend.values()].sort(
      (a, b) => b.amount - a.amount,
    );
    const vipCount = Math.ceil(sorted.length * 0.1);
    const vip = new Set(sorted.slice(0, vipCount));
    const returning = sorted.filter(
      (item) => !vip.has(item) && item.orders >= 2,
    ).length;
    const newcomers = sorted.filter(
      (item) => !vip.has(item) && item.orders === 1,
    ).length;
    return NextResponse.json(
      {
        users,
        usersMonth: usersMonthCount,
        usersLast: usersLastCount,
        totalRevenue,
        thisRevenue,
        lastRevenue,
        pendingSuppliers,
        pendingSuppliersCount: supplierTotal,
        pendingComplaints: complaints,
        pendingPosts,
        trend: six,
        segments: {
          vip: vipCount,
          returning,
          new: newcomers,
          total: sorted.length,
        },
        partial,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof AppError
            ? e.message
            : "Không tải được thống kê toàn nền tảng",
      },
      { status: e instanceof AppError ? e.statusCode : 503 },
    );
  }
}

export const dynamic = "force-dynamic";

export const GET = withProviderRoute(handlerGET);
