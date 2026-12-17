import { cookies } from "next/headers";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import StoreManagement from "../../../../frontend/settings/StoreManagement";
import DockerTenantStoreManagement from "../../../../frontend/settings/DockerTenantStoreManagement";

// Canonical Docker mode renders the unified StoreManagement page with real Basic/Pro/Enterprise tiers.
// Online mode renders StoreManagement in Shared DB/Shared Schema mode (or sandbox demo when explicitly toggled).
export default async function StoresPage() {
  if (selectBackend() === "docker-multitenant") {
    return <StoreManagement />;
  }
  const selected = (await cookies()).get("greenplus_admin_storage_view")?.value;
  if (selected === "docker" && process.env.GREENPLUS_TENANCY_DEMO === "true")
    return <DockerTenantStoreManagement />;
  return <StoreManagement />;
}
