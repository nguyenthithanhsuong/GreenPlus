export type StoreStatus = "active" | "inactive" | "closed";

export type StoreBackendMode = "docker-multitenant" | "supabase-online";
export type StoreDisplayTier = "basic" | "pro" | "enterprise" | null;
export type StoreRawTier = "regular" | "pro" | "enterprise" | null;
export type StoreIsolationModel =
  | "Shared DB / Shared Schema"
  | "Shared DB / Separate Schema"
  | "Database per Tenant"
  | "Chưa xác minh";
export type StoreProvisioningStatus =
  | "active"
  | "provisioned"
  | "provisioning"
  | "suspended"
  | "unregistered"
  | "failed"
  | "not_applicable";
export type StoreRoutingStatus =
  | "healthy"
  | "sync_mismatch"
  | "suspended"
  | "unregistered"
  | "not_applicable";

export type StoreRow = {
  store_id: string;
  name: string;
  description: string | null;
  address: string;
  ward: string | null;
  district: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  manager_id: string;
  status: StoreStatus;
  latitude: number | null;
  longitude: number | null;
  opening_time: string | null;
  closing_time: string | null;
  created_at: string | null;
  updated_at: string | null;
  backend_mode?: StoreBackendMode;
  tier?: StoreDisplayTier;
  raw_tier?: StoreRawTier;
  commercial_tier?: string | null;
  isolation_model?: StoreIsolationModel;
  provisioning_status?: StoreProvisioningStatus;
  routing_status?: StoreRoutingStatus;
  can_manage_tier?: boolean;
  tenant_slot?: string | null;
  schema_label?: string | null;
  database_label?: string | null;
  assignment_kind?: "shared" | "fixed" | "dynamic" | null;
  projection_synced?: boolean | null;
  projected_status?: string | null;
};

export type StoreTierCounts = {
  all: number;
  basic: number;
  pro: number;
  enterprise: number;
  unknown: number;
};

export type StoreSpareSlot = {
  slot: string;
  tier: "pro" | "enterprise";
  databaseKey: string;
  schema: string;
};

export type StoreOrphanedTenant = {
  storeId: string;
  tier: string;
  slot: string;
  registryStatus: string;
};

export type StoreListInfrastructure = {
  spareSlots: StoreSpareSlot[];
  orphanedTenants: StoreOrphanedTenant[];
};

export type CreateStoreInput = {
  name: string;
  description?: string | null;
  address: string;
  ward?: string | null;
  district?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  managerId: string;
  status?: StoreStatus;
  latitude?: number | string | null;
  longitude?: number | string | null;
  openingTime?: string | null;
  closingTime?: string | null;
};

export type UpdateStoreInput = {
  storeId: string;
  name?: string;
  description?: string | null;
  address?: string;
  ward?: string | null;
  district?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  managerId?: string;
  status?: StoreStatus;
  latitude?: number | string | null;
  longitude?: number | string | null;
  openingTime?: string | null;
  closingTime?: string | null;
};
