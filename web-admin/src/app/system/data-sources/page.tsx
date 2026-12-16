import Link from "next/link";
import AdminShell from "../../../../frontend/shared/AdminShell";
import StorageModeSetting from "../../../../frontend/settings/StorageModeSetting";

export default function DataSourcesPage() {
  return <AdminShell
    title="Nguồn dữ liệu"
    description="Cấu hình không gian Catalog demo riêng biệt với dữ liệu đăng nhập và nghiệp vụ."
    pageActions={<Link href="/system" className="text-sm font-semibold text-emerald-700 underline">Quay lại hệ thống</Link>}
  >
    <StorageModeSetting />
  </AdminShell>;
}
