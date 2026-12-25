import { selectBackend } from "../../../../packages/supabase-shared/src/backend-provider.mjs";
import {
  canonicalBridgeHeaders,
  canonicalGatewayBase,
} from "../../../../packages/supabase-shared/src/canonical-client.mjs";
import {
  computeTierCounts,
  isolationModelForTier,
  mapRawTierToDisplay,
  normalizeRequestedDockerTier,
} from "./store-tenancy.pure.mjs";
import { syncCanonicalControl } from "../../core/canonical-control-sync";
import { AppError } from "../../core/errors";
import { extractAdminToken } from "../../core/portal-tenant-db";
import { createServiceRoleSupabaseClient } from "../../core/supabase";
import type {
  StoreBackendMode,
  StoreDisplayTier,
  StoreIsolationModel,
  StoreListInfrastructure,
  StoreOrphanedTenant,
  StoreProvisioningStatus,
  StoreRawTier,
  StoreRoutingStatus,
  StoreRow,
  StoreSpareSlot,
  StoreTierCounts,
} from "./stores-management.types";

type GatewayTenantEntry = {
  storeId: string;
  tier: "regular" | "pro" | "enterprise";
  slot?: string;
  registryStatus: "PROVISIONED" | "ACTIVE" | "SUSPENDED" | string;
  databaseKey?: string | null;
  schema?: string | null;
  assignmentKind?: "shared" | "fixed" | "dynamic";
  projectionSynced?: boolean;
  projectedStatus?: string | null;
};

type GatewayTenantsResponse = {
  isPlatformAdmin?: boolean;
  items?: GatewayTenantEntry[];
  spareSlots?: StoreSpareSlot[];
  orphanedTenants?: StoreOrphanedTenant[];
};

export {
  computeTierCounts,
  isolationModelForTier,
  mapRawTierToDisplay,
  normalizeRequestedDockerTier,
};

function mapProvisioningStatus(
  registryStatus: string | undefined,
): StoreProvisioningStatus {
  if (!registryStatus) return "unregistered";
  if (registryStatus === "ACTIVE") return "active";
  if (registryStatus === "PROVISIONED") return "provisioned";
  if (registryStatus === "PROVISIONING") return "provisioning";
  if (registryStatus === "SUSPENDED") return "suspended";
  if (registryStatus === "FAILED") return "failed";
  return "unregistered";
}

function computeRoutingStatus(
  store: StoreRow,
  entry: GatewayTenantEntry | undefined,
): StoreRoutingStatus {
  if (!entry) return "unregistered";
  if (entry.registryStatus === "SUSPENDED") return "suspended";
  if (entry.registryStatus !== "ACTIVE") return "unregistered";
  if (entry.projectionSynced === false) return "sync_mismatch";
  if (store.status === "active" && entry.projectedStatus && entry.projectedStatus !== "active") {
    return "sync_mismatch";
  }
  return "healthy";
}

export async function fetchGatewayTenants(
  request: Request,
): Promise<GatewayTenantsResponse> {
  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  const session = extractAdminToken(request);
  if (!/^[a-f0-9]{64}$/.test(key) || !session) {
    throw new AppError("Canonical tenant registry unavailable", 503);
  }
  const base = canonicalGatewayBase();
  const response = await fetch(`${base}/v1/control/tenants`, {
    method: "GET",
    headers: {
      "x-greenplus-identity-key": key,
      "x-greenplus-session": session,
      ...canonicalBridgeHeaders(),
    },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const status = [401, 403, 404].includes(response.status)
      ? response.status
      : 503;
    throw new AppError("Không đọc được thông tin phân vùng tenant", status);
  }
  return (await response.json()) as GatewayTenantsResponse;
}

export async function enrichStoresWithTenancy(
  request: Request,
  actor: { id: string; role: string },
  stores: StoreRow[],
): Promise<{
  backendMode: StoreBackendMode;
  isolationSummary: string;
  items: StoreRow[];
  total: number;
  tierCounts: StoreTierCounts;
  infrastructure: StoreListInfrastructure | null;
}> {
  const mode = selectBackend() as StoreBackendMode;
  if (mode === "supabase-online") {
    const commercialMap = new Map<string, string>();
    if (stores.length > 0) {
      try {
        const db = createServiceRoleSupabaseClient();
        const { data } = await db
          .from("tenant_storage_registry")
          .select("store_id,storage_tier")
          .in(
            "store_id",
            stores.map((s) => s.store_id),
          );
        for (const row of (data ?? []) as Array<{
          store_id?: string;
          storage_tier?: string;
        }>) {
          if (row.store_id && row.storage_tier) {
            commercialMap.set(row.store_id, row.storage_tier);
          }
        }
      } catch {
        // Optional commercial metadata lookup must not fail Online stores list.
      }
    }
    const items: StoreRow[] = stores.map((store) => ({
      ...store,
      backend_mode: "supabase-online",
      tier: null,
      raw_tier: null,
      commercial_tier: commercialMap.get(store.store_id) ?? null,
      isolation_model: "Shared DB / Shared Schema",
      provisioning_status: "not_applicable",
      routing_status: "not_applicable",
      can_manage_tier: false,
      tenant_slot: null,
      schema_label: null,
      database_label: null,
      assignment_kind: null,
      projection_synced: null,
      projected_status: null,
    }));
    return {
      backendMode: "supabase-online",
      isolationSummary: "Shared DB / Shared Schema trên Supabase Online",
      items,
      total: items.length,
      tierCounts: computeTierCounts("supabase-online", items),
      infrastructure: null,
    };
  }

  const gatewayData = await fetchGatewayTenants(request);
  const byStore = new Map<string, GatewayTenantEntry>();
  for (const entry of gatewayData.items ?? []) {
    if (entry?.storeId) {
      byStore.set(entry.storeId, entry);
    }
  }
  const isPlatformAdmin = actor.role === "admin";
  const visibleStores = isPlatformAdmin ? stores : stores.filter((store) => byStore.get(store.store_id)?.registryStatus === "ACTIVE");
  const items: StoreRow[] = visibleStores.map((store) => {
    const entry = byStore.get(store.store_id);
    const displayTier = mapRawTierToDisplay(entry?.tier);
    const rawTier = (entry?.tier ?? null) as StoreRawTier;
    const provisioningStatus = mapProvisioningStatus(entry?.registryStatus);
    const routingStatus = computeRoutingStatus(store, entry);
    const dbLabel =
      entry?.databaseKey === "shared"
        ? "greenplus_full_shared"
        : (entry?.databaseKey ?? null);
    return {
      ...store,
      backend_mode: "docker-multitenant",
      tier: displayTier,
      raw_tier: rawTier,
      commercial_tier: null,
      isolation_model: isolationModelForTier("docker-multitenant", displayTier),
      provisioning_status: provisioningStatus,
      routing_status: routingStatus,
      can_manage_tier: isPlatformAdmin,
      tenant_slot: isPlatformAdmin ? (entry?.slot ?? null) : null,
      schema_label: isPlatformAdmin ? (entry?.schema ?? null) : null,
      database_label: isPlatformAdmin ? dbLabel : null,
      assignment_kind: isPlatformAdmin ? (entry?.assignmentKind ?? null) : null,
      projection_synced: entry?.projectionSynced ?? null,
      projected_status: entry?.projectedStatus ?? null,
    };
  });

  return {
    backendMode: "docker-multitenant",
    isolationSummary:
      "Docker Multi-tenancy: Basic (Shared Schema), Pro (Separate Schema), Enterprise (Database per Tenant)",
    items,
    total: items.length,
    tierCounts: computeTierCounts("docker-multitenant", items),
    infrastructure: isPlatformAdmin
      ? {
          spareSlots: gatewayData.spareSlots ?? [],
          orphanedTenants: gatewayData.orphanedTenants ?? [],
        }
      : null,
  };
}

export function resolveProvisionerUrl(env = process.env): string {
  const configured = env.GREENPLUS_PROVISIONER_URL?.trim();
  if (configured) {
    let u: URL;
    try {
      u = new URL(configured);
    } catch {
      throw new AppError("Cấu hình GREENPLUS_PROVISIONER_URL không hợp lệ", 503);
    }
    const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      (u.protocol !== "https:" && !(u.protocol === "http:" && loopback))
    ) {
      throw new AppError("GREENPLUS_PROVISIONER_URL không an toàn", 503);
    }
    if ((env.VERCEL === "1" || env.GREENPLUS_DOCKER_CONTAINER === "true") && (u.protocol !== "https:" || loopback)) {
      throw new AppError(
        "Môi trường hiện tại cần GREENPLUS_PROVISIONER_URL qua HTTPS tới máy chủ Docker",
        503,
      );
    }
    return u.toString();
  }
  if (env.VERCEL === "1" || env.GREENPLUS_DOCKER_CONTAINER === "true") {
    throw new AppError(
      "Môi trường hiện tại chưa cấu hình GREENPLUS_PROVISIONER_URL cho Pro/Enterprise",
      503,
    );
  }
  const port = Number(env.GREENPLUS_PROVISIONER_PORT || 4210);
  return `http://127.0.0.1:${port}/v1/provision`;
}

export async function provisionDockerStore(
  request: Request,
  store: StoreRow,
  tier: "basic" | "pro" | "enterprise",
): Promise<void> {
  if (tier === "basic") {
    await syncCanonicalControl(request, {
      storeId: store.store_id,
      userId: store.manager_id,
      storeStatus: store.status,
      tier: "regular",
    });
    return;
  }

  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  const session = extractAdminToken(request);
  if (!/^[a-f0-9]{64}$/.test(key) || !session) {
    throw new AppError("Canonical provisioning authentication unavailable", 503);
  }
  const url = resolveProvisionerUrl();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-greenplus-identity-key": key,
      "x-greenplus-session": session,
      ...canonicalBridgeHeaders(),
    },
    body: JSON.stringify({
      storeId: store.store_id,
      tier,
    }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) {
    const errPayload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    const status = [400, 401, 403, 404, 409].includes(response.status)
      ? response.status
      : 503;
    throw new AppError(
      errPayload?.error ||
        `Cấp phát hạ tầng ${tier.toUpperCase()} thất bại (HTTP ${response.status})`,
      status,
    );
  }
}
