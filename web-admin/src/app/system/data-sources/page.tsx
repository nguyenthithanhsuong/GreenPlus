import Link from "next/link";
import AdminShell from "../../../../frontend/shared/AdminShell";
import StorageModeSetting from "../../../../frontend/settings/StorageModeSetting";

export default function DataSourcesPage() {
  return <AdminShell
    title="Nguồn dữ liệu"
    description="Nhà cung cấp đang phục vụ dữ liệu nghiệp vụ và trạng thái kết nối."
    pageActions={<Link href="/system" className="text-sm font-semibold text-emerald-700 underline">Quay lại hệ thống</Link>}
  >
    <StorageModeSetting />
  </AdminShell>;
}
