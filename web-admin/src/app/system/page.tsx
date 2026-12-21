import Link from "next/link";
import { runtimeProviderEnabled } from "../../../../packages/supabase-shared/src/provider-context.mjs";
import { Building2, BrainCircuit, Database, Server, Shield, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import AdminShell from "../../../frontend/shared/AdminShell";
import AiServiceStatus from "../../../frontend/settings/AiServiceStatus";

type Section = { href: string; title: string; description: string; icon: LucideIcon };
export const dynamic = "force-dynamic";

function systemSections(): Section[] {
  return [
    ...(runtimeProviderEnabled() ? [{ href: "/control", title: "Supabase & Docker (Control Plane)", description: "Danh sách cửa hàng, định tuyến, metrics và quản trị tenant qua tài khoản Global Admin.", icon: Database }] : []),
    { href: "/system/data-sources", title: "Nguồn dữ liệu", description: "Kiểm tra nhà cung cấp dữ liệu nghiệp vụ đang hoạt động.", icon: Database },
    { href: "/system/infrastructure", title: "Hạ tầng Docker", description: "Xem dịch vụ Canonical và trạng thái tenant.", icon: Server },
    { href: "/settings/stores", title: "Cửa hàng trên nền tảng", description: "Quản lý tenant và trạng thái cửa hàng.", icon: Building2 },
    { href: "/users", title: "Tài khoản", description: "Quản lý người dùng theo phân quyền nền tảng.", icon: Users },
    { href: "/roles", title: "Vai trò và quyền", description: "Xem và quản lý vai trò của hệ thống.", icon: ShieldCheck },
    { href: "/greencreators", title: "Kiểm duyệt nội dung", description: "Rà soát nội dung trên nền tảng.", icon: Shield },
    { href: "/ai/chat", title: "Trợ lý và kho tri thức", description: "Hỗ trợ vận hành và tra cứu kiến thức đã duyệt.", icon: BrainCircuit },
  ];
}

export default function SystemPage() {
  return <AdminShell title="Hệ thống" description="Công cụ quản trị nền tảng dành riêng cho Admin.">
    <AiServiceStatus />
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Chức năng hệ thống">
      {systemSections().map(({ href, title, description, icon: Icon }) => (
        <Link key={href} href={href} className="group rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
          <span className="mb-4 inline-flex rounded-xl bg-emerald-50 p-3 text-emerald-700"><Icon size={22} aria-hidden="true" /></span>
          <h2 className="text-base font-bold text-slate-900 group-hover:text-emerald-700">{title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        </Link>
      ))}
    </section>
  </AdminShell>;
}
