export function normalizeRequestedDockerTier(raw) {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v === "basic" || v === "regular") return "basic";
  if (v === "pro") return "pro";
  if (v === "enterprise") return "enterprise";
  return null;
}

export function mapRawTierToDisplay(raw) {
  if (raw === "regular" || raw === "basic") return "basic";
  if (raw === "pro") return "pro";
  if (raw === "enterprise") return "enterprise";
  return null;
}

export function isolationModelForTier(mode, tier) {
  if (mode === "supabase-online") return "Shared DB / Shared Schema";
  if (tier === "basic") return "Shared DB / Shared Schema";
  if (tier === "pro") return "Shared DB / Separate Schema";
  if (tier === "enterprise") return "Database per Tenant";
  return "Chưa xác minh";
}

export function computeTierCounts(mode, items) {
  if (mode === "supabase-online") {
    return {
      all: items.length,
      basic: 0,
      pro: 0,
      enterprise: 0,
      unknown: 0,
    };
  }
  let basic = 0;
  let pro = 0;
  let enterprise = 0;
  let unknown = 0;
  for (const item of items) {
    const inconsistent =
      item.tier === null ||
      item.tier === undefined ||
      item.routing_status === "sync_mismatch" ||
      item.routing_status === "unregistered" ||
      item.provisioning_status === "failed" ||
      item.provisioning_status === "unregistered";
    if (item.tier === "basic") basic += 1;
    else if (item.tier === "pro") pro += 1;
    else if (item.tier === "enterprise") enterprise += 1;
    if (inconsistent) unknown += 1;
  }
  return {
    all: items.length,
    basic,
    pro,
    enterprise,
    unknown,
  };
}
