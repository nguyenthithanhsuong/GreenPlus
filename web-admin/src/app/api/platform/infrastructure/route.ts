import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { backendReadiness } from "../../../../../../packages/supabase-shared/src/readiness.mjs";
import { canonicalBridgeHeaders } from "../../../../../../packages/supabase-shared/src/canonical-client.mjs";
import { AppError } from "../../../../../backend/core/errors";
import { portalActor } from "../../../../../backend/core/manager-scope";
import { extractAdminToken } from "../../../../../backend/core/portal-tenant-db";
import { fetchGatewayTenants, resolveProvisionerUrl } from "../../../../../backend/modules/stores/store-tenancy.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

async function inspectInfrastructure(request: Request): Promise<unknown[] | null> {
  try {
    const url = new URL(resolveProvisionerUrl());
    if (!url.pathname.endsWith("/v1/provision")) return null;
    url.pathname = url.pathname.replace(/\/provision$/, "/infrastructure");
    const response = await fetch(url, {
      headers: {
        ...canonicalBridgeHeaders(),
        "x-greenplus-identity-key": process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "",
        "x-greenplus-session": extractAdminToken(request),
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return Array.isArray(payload?.services) ? payload.services : null;
  } catch {
    return null;
  }
}

async function handlerGET(request: Request) {
  try {
    const actor = await portalActor(request);
    if (actor.role !== "admin") throw new AppError("Forbidden", 403);
    const readiness = await backendReadiness();
    const checkedAt = new Date().toISOString();
    if (!readiness.provider) throw new AppError("Provider unavailable", 503);
    if (readiness.provider === "supabase-online") {
      return Response.json({ ...readiness, checkedAt, services: null, tenants: null }, { headers });
    }
    const [services, registry] = await Promise.all([
      inspectInfrastructure(request),
      fetchGatewayTenants(request).catch(() => null),
    ]);
    const tenants = registry?.isPlatformAdmin === true && Array.isArray(registry.items)
      ? registry.items.map(({ storeId, tier, registryStatus, projectionSynced }) => ({
        storeId, tier, registryStatus, projectionSynced,
      }))
      : null;
    return Response.json({ ...readiness, checkedAt, services, tenants }, { headers });
  } catch (error) {
    const status = error instanceof AppError ? error.statusCode : 503;
    return Response.json({ error: "Không thể xem trạng thái hạ tầng." }, { status, headers });
  }
}

export const GET = withProviderRoute(handlerGET);
