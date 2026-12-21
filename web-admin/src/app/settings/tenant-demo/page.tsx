import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { runtimeProviderEnabled } from "../../../../../packages/supabase-shared/src/provider-context.mjs";
import { selectBackend } from "../../../../../packages/supabase-shared/src/backend-provider.mjs";
import AdminShell from "../../../../frontend/shared/AdminShell";
import CatalogLabEntry from "../../../../frontend/settings/CatalogLabEntry";
import DockerCatalogWorkspace from "../../../../frontend/settings/DockerCatalogWorkspace";
import DockerCommerceWorkspace from "../../../../frontend/settings/DockerCommerceWorkspace";
import DockerTenantStoreManagement from "../../../../frontend/settings/DockerTenantStoreManagement";

export default async function CatalogLabPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  if (runtimeProviderEnabled() || process.env.GREENPLUS_TENANCY_DEMO !== "true" || selectBackend() !== "supabase-online") notFound();
  const enabled = (await cookies()).get("greenplus_admin_storage_view")?.value === "docker";
  if (!enabled) return (
    <AdminShell title="Catalog lab" description="Không gian thử nghiệm sử dụng dữ liệu mẫu.">
      <CatalogLabEntry />
    </AdminShell>
  );
  const { section } = await searchParams;
  if (section === "products") return <DockerCatalogWorkspace kind="catalog-products" />;
  if (section === "categories") return <DockerCatalogWorkspace kind="categories" />;
  if (section === "orders" || section === "inventory") return <DockerCommerceWorkspace kind={section} />;
  return <DockerTenantStoreManagement />;
}
