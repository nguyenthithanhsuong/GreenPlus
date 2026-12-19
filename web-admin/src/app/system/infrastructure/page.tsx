import AdminShell from "../../../../frontend/shared/AdminShell";
import InfrastructureDashboard from "../../../../frontend/settings/InfrastructureDashboard";

export default function InfrastructurePage() {
  return (
    <AdminShell title="Hạ tầng Docker" description="Kiểm tra dịch vụ và trạng thái định tuyến tenant.">
      <InfrastructureDashboard />
    </AdminShell>
  );
}
