import type {
  StoreBackendMode,
  StoreDisplayTier,
  StoreIsolationModel,
  StoreRow,
  StoreTierCounts,
} from "./stores-management.types";

export function normalizeRequestedDockerTier(
  raw: unknown,
): "basic" | "pro" | "enterprise" | null;

export function mapRawTierToDisplay(
  raw: string | null | undefined,
): StoreDisplayTier;

export function isolationModelForTier(
  mode: StoreBackendMode,
  tier: StoreDisplayTier,
): StoreIsolationModel;

export function computeTierCounts(
  mode: StoreBackendMode,
  items: Pick<StoreRow, "tier" | "routing_status" | "provisioning_status">[],
): StoreTierCounts;
