import { staffCookiePattern } from "@/lib/staff-surface";
import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { selectBackend } from "../../../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalSession } from "../../../../../../packages/supabase-shared/src/canonical-request.mjs";
import { createCanonicalAdminClient } from "../../../../../../packages/supabase-shared/src/canonical-client.mjs";
import { canonicalEventStream, canonicalMultiEventStream } from "../../../../../../packages/supabase-shared/src/canonical-sse.mjs";
import { uuid } from "../../../../../../packages/supabase-shared/src/business-api.mjs";
import { getIdentityDb } from "../../../../../backend/core/identity-db";
import { createServiceRoleSupabaseClient } from "../../../../../backend/core/supabase";
import { AuthService } from "../../../../../backend/modules/auth/auth.service";
import { managerStoreIds } from "../../../../../backend/core/manager-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Audited changes are pushed to the browser over SSE (8s database cursor fallback).
// This is near-real-time, NOT a claim of Supabase postgres_changes subscriptions.
async function dockerStream(request: Request) {
  try {
    const session = canonicalSession(request, "admin");
    const identity = await new AuthService().verifySession(session);
    const db = getIdentityDb();
    const { data: user, error } = await db.from("users").select("user_id,status,roles(role_name)").eq("user_id", identity.id).maybeSingle();
    if (error) return new Response(null, { status: 503 });
    const relation = user?.roles as unknown as { role_name?: string } | { role_name?: string }[] | null;
    const role = (Array.isArray(relation) ? relation[0]?.role_name : relation?.role_name)?.toLowerCase();
    // Same role policy as the Online stream; verified server-side, not from the request.
    if (!user || user.status !== "active" || !role || role !== identity.role?.toLowerCase() || !["admin", "manager", "employee"].includes(role))
      return new Response(null, { status: 403 });
    const explicit = new URL(request.url).searchParams.get("storeId") ?? request.headers.get("x-greenplus-store-id");
    const cookie = request.headers.get("cookie")?.match(staffCookiePattern("store"))?.[1];
    const chosen = explicit ?? (cookie ? decodeURIComponent(cookie) : null);
    let stores: string[];
    if (chosen) {
      stores = [uuid(chosen)]; // The gateway authorizes the selected store on every read.
    } else if (role === "admin") {
      // A platform Admin without a selected store follows all active stores (Online: platform-wide feed).
      const { data, error: storeError } = await db.from("stores").select("store_id").eq("status", "active").order("store_id").limit(51);
      if (storeError) return new Response(null, { status: 503 });
      stores = (data ?? []).map(row => String(row.store_id));
    } else if (role === "manager") {
      stores = await managerStoreIds(identity.id);
    } else {
      const { data, error: memberError } = await db.from("store_members").select("store_id").eq("user_id", identity.id).eq("status", "active");
      if (memberError) return new Response(null, { status: 503 });
      stores = (data ?? []).map(row => String(row.store_id));
    }
    stores = [...new Set(stores)];
    if (!stores.length) return idleStream(request); // Same as Online: authorized, but nothing visible.
    const reader = (storeId: string) => {
      const call = createCanonicalAdminClient({ session, storeId });
      return (query: Record<string, string>) => call("events", { query });
    };
    // The gateway checks session, membership, and entity grants on head and every poll.
    if (stores.length === 1) return await canonicalEventStream({ request, storeId: stores[0], read: reader(stores[0]) });
    return await canonicalMultiEventStream({ request, stores: stores.map(storeId => ({ storeId, read: reader(storeId) })) });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    return new Response(null, { status: [400, 401, 403, 404, 503].includes(status) ? status : 401 });
  }
}

function idleStream(request: Request) {
  const encoder = new TextEncoder();
  let tick: ReturnType<typeof setInterval> | undefined;
  let stop: ReturnType<typeof setTimeout> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(": connected\n\n"));
      const close = () => { if (tick) clearInterval(tick); if (stop) clearTimeout(stop); try { controller.close(); } catch {} };
      tick = setInterval(() => { try { controller.enqueue(encoder.encode(": heartbeat\n\n")); } catch { close(); } }, 8000);
      stop = setTimeout(close, 55_000);
      request.signal.addEventListener("abort", close, { once: true });
    },
    cancel() { if (tick) clearInterval(tick); if (stop) clearTimeout(stop); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "private, no-cache, no-transform", "X-Accel-Buffering": "no" } });
}

async function handlerGET(request: Request) {
  if (selectBackend() === "docker-multitenant") return dockerStream(request);
  const token = request.headers.get("cookie")?.match(staffCookiePattern("auth"))?.[1];
  if (!token) return new Response(null, { status: 401 });
  const db = createServiceRoleSupabaseClient();
  try {
    const identity = await new AuthService().verifySession(decodeURIComponent(token));
    const { data: member, error } = await db.from("users")
      .select("user_id,status,roles(role_name)").eq("user_id", identity.id).maybeSingle();
    const relation = member?.roles as unknown as { role_name?: string } | { role_name?: string }[] | null;
    const role = (Array.isArray(relation) ? relation[0]?.role_name : relation?.role_name)?.toLowerCase();
    if (error || !member || member.status !== "active" || role !== identity.role?.toLowerCase() || !role || !["admin","manager","employee"].includes(role)) {
      return new Response(null, { status: 403 });
    }
    let stores: string[] | null = null;
    if (role === "manager") stores = await managerStoreIds(identity.id);
    if (role === "employee") {
      const { data, error: storeError } = await db.from("store_members")
        .select("store_id").eq("user_id", identity.id).eq("status", "active");
      if (storeError) return new Response(null, { status: 503 });
      stores = (data ?? []).map(x => x.store_id);
    }
    const allowed = stores;
    const encoder = new TextEncoder();
    let tick: ReturnType<typeof setInterval> | undefined;
    let stop: ReturnType<typeof setTimeout> | undefined;
    let cursor = new Date().toISOString();
    let inFlight = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(": connected\n\n"));
        const close = () => { if (tick) clearInterval(tick); if (stop) clearTimeout(stop); try { controller.close(); } catch {} };
        const poll = async () => {
          if (request.signal.aborted) { close(); return; }
          if (inFlight || (allowed && allowed.length === 0)) return;
          inFlight = true;
          try {
            let query = db.from("audit_logs").select("id,action,entity,created_at")
              .gt("created_at", cursor).order("created_at", { ascending: false }).limit(1);
            if (allowed) query = query.in("store_id", allowed);
            const { data, error: readError } = await query;
            if (!readError && data?.length) {
              const latest = data[0];
              cursor = latest.created_at;
              controller.enqueue(encoder.encode(`event: activity\ndata: ${JSON.stringify({ action: latest.action, entity: latest.entity, createdAt: latest.created_at })}\n\n`));
            }
          } catch { /* Connection may have closed; the next EventSource reconnect retries. */ }
          finally { inFlight = false; }
        };
        tick = setInterval(() => { controller.enqueue(encoder.encode(": heartbeat\n\n")); void poll(); }, 8000);
        stop = setTimeout(close, 55_000);
        request.signal.addEventListener("abort", close, { once: true });
      },
      cancel() { if (tick) clearInterval(tick); if (stop) clearTimeout(stop); },
    });
    return new Response(stream, { headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-transform",
      "X-Accel-Buffering": "no",
      "Connection": "keep-alive",
    } });
  } catch { return new Response(null, { status: 401 }); }
}

export const GET = withProviderRoute(handlerGET);
