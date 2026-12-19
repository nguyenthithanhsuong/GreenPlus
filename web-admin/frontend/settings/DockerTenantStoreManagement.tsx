"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Building2, Plus, Search, ServerCog } from "lucide-react";
import DockerCatalogManager from "./DockerCatalogManager";
import DockerOperationsPanel from "./DockerOperationsPanel";
import AdminShell from "../shared/AdminShell";

type Tier = "regular" | "pro" | "enterprise";
type Store = { store_id: string; name: string; tier: Tier; slot: string };

export default function DockerTenantStoreManagement() {
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState("");
  const [tier, setTier] = useState<Tier>("regular");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  const [search,setSearch]=useState("");
  const [formOpen,setFormOpen]=useState(false);
  const filtered=stores.filter(s=>`${s.name} ${s.tier} ${s.slot}`.toLowerCase().includes(search.toLowerCase()));
  async function refresh() {
    const response = await fetch("/api/tenant-demo", { cache: "no-store" });
    const json = await response.json();
    if (!response.ok) throw new Error(json.error || "Không tải được danh sách");
    setStores(json.items || []);
  }
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
  }, []);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!connected) return;
    setNotice("");
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/tenant-demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tier }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Provisioning failed");
      setName("");
      setFormOpen(false);
      if(response.status===202) setNotice("Đã nhận yêu cầu. Host worker đang khởi tạo; xem trạng thái trong Catalog Operations.");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }
  return (
    <AdminShell fullWidth title="Các cửa hàng Docker" description="Quản lý cửa hàng Docker và tài nguyên tenant">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-2xl font-bold text-slate-900">Quản lý cửa hàng Docker</h1><p className="mt-1 text-sm text-slate-500">Catalog sandbox · tách biệt với dữ liệu nghiệp vụ chính.</p></div>
          <div className="flex items-center gap-3"><Link href="/system" className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700">Hệ thống</Link><button type="button" disabled={!connected} onClick={()=>setFormOpen(v=>!v)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Plus size={18}/> Thêm cửa hàng</button></div>
        </div>
        <nav aria-label="Catalog lab" className="flex flex-wrap gap-4 text-sm font-medium text-emerald-700">
          <Link href="/settings/tenant-demo?section=products" className="underline">Sản phẩm</Link>
          <Link href="/settings/tenant-demo?section=categories" className="underline">Danh mục</Link>
          <Link href="/settings/tenant-demo?section=inventory" className="underline">Tồn kho</Link>
          <Link href="/settings/tenant-demo?section=orders" className="underline">Đơn hàng</Link>
        </nav>
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {([['Tổng đang hoạt động',stores.length],['Regular',stores.filter(s=>s.tier==='regular').length],['Pro',stores.filter(s=>s.tier==='pro').length],['Enterprise',stores.filter(s=>s.tier==='enterprise').length]] as const).map(([label,count])=><div key={label} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><span className="inline-flex rounded-xl bg-emerald-50 p-2 text-emerald-700"><Building2 size={20}/></span><p className="mt-3 text-sm text-slate-500">{label}</p><p className="text-2xl font-bold text-slate-900">{count}</p></div>)}
        </div>
        {formOpen&&connected&&<form onSubmit={create} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><h2 className="mb-4 font-semibold text-slate-900">Thêm cửa hàng</h2><div className="grid gap-4 md:grid-cols-2"><label className="flex flex-col gap-2 text-sm font-medium">Tên cửa hàng<input required minLength={2} maxLength={120} className="rounded-xl border border-gray-200 px-3 py-2.5" value={name} onChange={e=>setName(e.target.value)}/></label><label className="flex flex-col gap-2 text-sm font-medium">Loại phân vùng<select className="rounded-xl border border-gray-200 px-3 py-2.5" value={tier} onChange={e=>setTier(e.target.value as Tier)}><option value="regular">Regular — Shared Schema</option><option value="pro">Pro — Separate Schema</option><option value="enterprise">Enterprise — Database per Tenant</option></select></label></div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setFormOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Hủy</button><button disabled={loading||!connected} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{loading?"Đang tạo…":"Tạo cửa hàng"}</button></div></form>}
        {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <DockerOperationsPanel search={search} onConnection={setConnected} onActiveStores={setStores} onChanged={()=>{void refresh().catch(()=>{});}} />
        <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-semibold"><ServerCog size={20}/> Dữ liệu cửa hàng demo</h2><label className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm"><Search size={16}/><input aria-label="Tìm cửa hàng" placeholder="Tìm cửa hàng…" value={search} onChange={e=>setSearch(e.target.value)} className="bg-transparent outline-none"/></label></div><label className="flex flex-col gap-2 text-sm font-medium">Chọn cửa hàng<select className="rounded-xl border border-gray-200 p-2.5" value={selectedStore} onChange={e=>setSelectedStore(e.target.value)}><option value="">Chọn cửa hàng đang hoạt động</option>{filtered.map(s=><option key={s.store_id} value={s.store_id}>{s.name} ({s.tier})</option>)}</select></label>{selectedStore&&stores.some(s=>s.store_id===selectedStore)&&<DockerCatalogManager storeId={selectedStore}/>}</section>
      </div>
    </AdminShell>
  );
}
