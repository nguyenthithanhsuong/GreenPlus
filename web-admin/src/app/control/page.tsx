"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { StoreDetail, ServiceDiagnostics, RoutingAudit, DockerPressureMetrics } from "./PlatformViews";
import { Activity, Building2, Database, HardDrive, Layers3, RefreshCw, Server, ShieldCheck } from "lucide-react";

type Provider = "supabase-online" | "docker-multitenant";
type Status = {provider:Provider;version:number;paused:boolean;leases:number;health:Record<Provider,boolean>};
type OnlineStore = {store_id:string;name:string;status:string|null;city:string|null;updated_at:string|null};
type Metrics = {postgresVersion:string;databaseBytes:number;schemaBytes:number;tables:number;migrationCount:number;latestMigration:string;products:number;orders:number;inventory:number;projectedStatus:string|null};
type Operation = "suspend"|"upgrade"|"activate";
type Tenant = {storeId:string;name:string|null;businessStatus:string|null;tier:string;slot:string;status:string;boundAt:string;assignmentKind:string;database:string;schema:string;metrics:Metrics|null;expectedMigrations:number;expectedLatest:string;actions:Operation[]};
type Service = {service:string;state:string;health:string|null;publishedPorts:number[];storeId:string|null};
type Job = {id:string;store_id:string;action:Operation;state:string;created_at:string;finished_at:string|null};
type PageData<T> = {items:T[];total:number;page:number};
type DockerData = PageData<Tenant>&{services:Service[]|null;jobs:Job[]|null;operatorEnabled:boolean;checkedAt:string};
const providers:{id:Provider;name:string}[]=[{id:"supabase-online",name:"Supabase Online"},{id:"docker-multitenant",name:"Docker Canonical"}];
const labels:Record<Operation,string>={suspend:"Khóa định tuyến",upgrade:"Cập nhật migration",activate:"Mở khóa / Kích hoạt"};
const button="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
const primary="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40";
const inputStyle="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-3 text-sm";
const tierName=(tier:string)=>tier==="regular"?"Basic":tier==="pro"?"Pro":tier==="enterprise"?"Enterprise":tier;
const model=(tier:string)=>tier==="regular"?"Shared DB · Shared schema":tier==="pro"?"Shared DB · Separate schema":"Dedicated database";
const bytes=(n:number)=>!Number.isFinite(n)?"—":n>=1073741824?(n/1073741824).toFixed(2)+" GB":(n/1048576).toFixed(1)+" MB";
const fmt=(s:string|null)=>s?new Date(s).toLocaleString("vi-VN"):"—";

function Badge({ok,children}:{ok:boolean;children:ReactNode}){
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${ok?"bg-emerald-100 text-emerald-800":"bg-amber-100 text-amber-900"}`}>{children}</span>;
}
function Pagination({page,total,onPage}:{page:number;total:number;onPage:(n:number)=>void}){
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
    <span>{total?Math.min(page*10+1,total):0}–{Math.min((page+1)*10,total)} / {total} cửa hàng</span>
    <div className="flex gap-2"><button className={button} disabled={page===0} onClick={()=>onPage(page-1)}>Trước</button><button className={button} disabled={(page+1)*10>=total} onClick={()=>onPage(page+1)}>Sau</button></div>
  </div>;
}
function Field({label,value}:{label:string;value:ReactNode}){
  return <div className="min-w-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-all text-sm font-medium text-slate-800">{value}</dd></div>;
}

export default function ControlPage(){
  const [view,setView]=useState<{section:string;provider:string;storeId:string}>({section:"",provider:"",storeId:""});
  useEffect(()=>{const p=new URLSearchParams(window.location.search);setView({section:p.get("section")??"",provider:p.get("provider")??"",storeId:p.get("storeId")??""});},[]);
  const overview=!view.section;
  const [status,setStatus]=useState<Status|null>(null);
  const [initial,setInitial]=useState(true);
  const [target,setTarget]=useState<Provider>("supabase-online");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [otp,setOtp]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [online,setOnline]=useState<PageData<OnlineStore>|null>(null);
  const [docker,setDocker]=useState<DockerData|null>(null);
  const [onlineError,setOnlineError]=useState("");
  const [dockerError,setDockerError]=useState("");
  const [onlinePage,setOnlinePage]=useState(0);
  const [dockerPage,setDockerPage]=useState(0);
  const [maintenanceConsent,setMaintenanceConsent]=useState(false);
  const dataGeneration=useRef(0);
  const dataInFlight=useRef(false);

  const refreshStatus=useCallback(async()=>{
    try{
      const r=await fetch("/api/control-plane",{cache:"no-store"});
      if(r.status===401){dataGeneration.current++;setStatus(null);setOnline(null);setDocker(null);return;}
      if(!r.ok)throw Error("Không xác minh được Control Plane. Kiểm tra cấu hình Control Plane.");
      setStatus(await r.json() as Status);
    }catch(e){setStatus(null);setOnline(null);setDocker(null);setError(e instanceof Error?e.message:"Không thể làm mới.");}
    finally{setInitial(false);}
  },[]);
  useEffect(()=>{void refreshStatus();},[refreshStatus]);
  const authenticated=!!status;
  const refreshData=useCallback(async()=>{
    if(dataInFlight.current)return;
    dataInFlight.current=true;
    const generation=++dataGeneration.current;
    const load=async(view:string,page:number)=>{
      const r=await fetch(`/api/control-plane?view=${view}&page=${page}`,{cache:"no-store"});
      if(!r.ok)throw Error(view==="docker"?"Không truy cập được Docker Operator. Kiểm tra bridge, provisioner và tunnel.":"Không truy cập được danh sách Supabase.");
      return r.json();
    };
    try{await Promise.all([
      load("online",onlinePage).then(data=>{if(generation===dataGeneration.current){setOnline(data);setOnlineError("");}}).catch(e=>{if(generation===dataGeneration.current){setOnline(null);setOnlineError(e.message);}}),
      load("docker",dockerPage).then(data=>{if(generation===dataGeneration.current){setDocker(data);setDockerError("");}}).catch(e=>{if(generation===dataGeneration.current){setDocker(null);setDockerError(e.message);}}),
    ]);}finally{dataInFlight.current=false;}
  },[onlinePage,dockerPage]);
  useEffect(()=>{
    if(!authenticated||!overview)return;
    void refreshData();
    const timer=window.setInterval(()=>{void refreshStatus();void refreshData();},20000);
    return ()=>window.clearInterval(timer);
  },[authenticated,overview,refreshStatus,refreshData]);

  async function action(body:Record<string,unknown>){
    setBusy(true);setError("");setNotice("");
    try{
      const r=await fetch("/api/control-plane",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await r.json();
      if(!r.ok)throw Error(data.error??"Thao tác bị từ chối");
      if(r.status===202)setNotice("Đã nhận tác vụ. Theo dõi kết quả bên dưới; chưa xác nhận hoàn thành.");
      if(body.action==="logout"){dataGeneration.current++;setMaintenanceConsent(false);setOnline(null);setDocker(null);}
      await refreshStatus();
      if(body.action!=="login"&&body.action!=="logout")await refreshData();
    }catch(e){setError(e instanceof Error?e.message:"Thao tác bị từ chối");}
    finally{setBusy(false);setPassword("");setOtp("");}
  }
  function login(e:FormEvent){e.preventDefault();void action({action:"login",email,password,otp});}
  function maintain(tenant:Tenant,operation:Operation){
    if(!status||!maintenanceConsent)return;
    if(window.confirm(`${labels[operation]} cho ${tenant.name??tenant.storeId}? Đã sao lưu và dừng tất cả luồng ghi ngoài chế độ demo. Không chuyển dữ liệu giữa provider.`))
      void action({action:"docker-maintenance",operation,storeId:tenant.storeId,version:status.version,confirmed:true});
  }
  const maintenanceReady=!!status?.paused&&status.leases===0&&!!docker?.operatorEnabled&&maintenanceConsent&&!busy;

  return <main className="min-h-screen bg-slate-50 text-slate-900">
    <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-8">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-emerald-700 p-2.5 text-white"><Layers3 size={23}/></span><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">GreenPlus / Quản trị nền tảng</p><h1 className="text-xl font-bold sm:text-2xl">Control Plane</h1></div></div>
        <div className="flex flex-wrap items-center gap-2"><Badge ok={false}>Demo · giới hạn ghi nghiệp vụ</Badge><Link href="/login" className={button}>Đăng nhập nghiệp vụ</Link>{status&&<a href="/control?section=services" className={button}>Kiểm thử dịch vụ</a>}{status&&<a href="/control?section=metrics" className={button}>Metrics & tải tenant</a>}{status&&<button onClick={()=>void action({action:"logout"})} disabled={busy} className={button}>Đăng xuất</button>}</div>
      </div>
    </header>
    <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-8">
      {error&&<p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice&&<p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {initial?<p role="status" className="py-12 text-center text-sm text-slate-500">Đang kiểm tra phiên quản trị…</p>:!status?<form onSubmit={login} className="mx-auto max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-emerald-700"><ShieldCheck size={22}/><h2 className="text-lg font-semibold text-slate-900">Đăng nhập Global Admin</h2></div>
        <label className="block text-sm font-medium">Email<input className={inputStyle} required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label className="block text-sm font-medium">Mật khẩu<input className={inputStyle} required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <label className="block text-sm font-medium">Mã xác thực MFA<input className={inputStyle} required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" value={otp} onChange={e=>setOtp(e.target.value)}/></label>
        <button disabled={busy} className={primary+" w-full"}>Đăng nhập</button>
      </form>:view.section==="services"?<ServiceDiagnostics/>:view.section==="metrics"?<DockerPressureMetrics/>:view.section==="store"&&(view.provider==="online"||view.provider==="docker")?<StoreDetail provider={view.provider} storeId={view.storeId}/>:<div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Điều hướng quản trị" className="flex flex-wrap gap-2 self-start rounded-xl border border-slate-200 bg-white p-3 lg:sticky lg:top-4 lg:flex-col">
          {([{id:"routing",name:"Định tuyến",icon:Activity},{id:"supabase",name:"Supabase",icon:Database},{id:"docker",name:"Docker",icon:Server},{id:"jobs",name:"Nhật ký vận hành",icon:HardDrive}] as const).map(({id,name,icon:Icon})=><a key={id} href={"#"+id} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-800"><Icon size={18}/>{name}</a>)}
        </nav>
        <div className="min-w-0 space-y-6">
          <section id="routing" className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Định tuyến dữ liệu</h2><button className={button} disabled={busy} onClick={()=>{void refreshStatus();void refreshData();}}><RefreshCw size={15} className="mr-2 inline"/>Làm mới</button></div>
            <div className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Provider hiện tại" value={providers.find(p=>p.id===status.provider)?.name}/>
              <Field label="Phiên bản routing" value={status.version}/>
              <Field label="Trạng thái" value={<Badge ok={!status.paused}>{status.paused?"Đã tạm dừng":"Đang phục vụ"}</Badge>}/>
              <Field label="Lease đang giữ" value={status.leases}/>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">{providers.map(p=><label key={p.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${target===p.id?"border-emerald-600 bg-emerald-50":"border-slate-200"}`}><input type="radio" name="target" checked={target===p.id} onChange={()=>setTarget(p.id)}/><span className="flex-1 text-sm font-semibold">{p.name}</span><Badge ok={status.health[p.id]}>{status.health[p.id]?"Có kết nối DB":"Chưa sẵn sàng"}</Badge></label>)}</div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className={button} disabled={busy||status.paused} onClick={()=>void action({action:"pause",version:status.version})}>Tạm dừng lưu lượng</button>
              <button className={primary} disabled={busy||!status.paused||status.leases!==0||!status.health[target]} onClick={()=>{if(window.confirm("Chuyển provider? Phiên nghiệp vụ cần đăng nhập lại."))void action({action:"activate",version:status.version,provider:target});}}>Chuyển provider đã chọn</button>
              <button className={button} disabled={busy||!status.paused||status.leases!==0||!status.health[status.provider]} onClick={()=>void action({action:"resume",version:status.version})}>Tiếp tục provider hiện tại</button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Chuyển routing không di chuyển dữ liệu. Chế độ demo chỉ cho phép đọc nghiệp vụ (ngoại trừ đăng nhập/đăng xuất); tài khoản Global Admin độc lập.</p>
          </section>
          <section id="supabase" className="scroll-mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5"><div className="flex items-center gap-3"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><Database size={22}/></span><div><h2 className="text-lg font-semibold">Supabase Online</h2><p className="text-sm text-slate-500">Shared database · Shared schema · RLS</p></div></div><Badge ok={!!online}>{online?"Danh sách đã tải":"Chưa có danh sách"}</Badge></div>
            {onlineError?<p role="alert" className="px-5 pb-5 text-sm text-amber-800">{onlineError}</p>:!online?<p className="px-5 pb-5 text-sm text-slate-500">Đang tải cửa hàng…</p>:<><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3">Cửa hàng</th><th className="px-5 py-3">Thành phố</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3">Cập nhật</th></tr></thead><tbody>{online.items.map(store=><tr key={store.store_id} className="border-t border-slate-100"><td className="px-5 py-3 font-semibold"><a className="text-emerald-700 underline" href={"/control?section=store&provider=online&storeId="+store.store_id}>{store.name}</a></td><td className="px-5 py-3">{store.city??"—"}</td><td className="px-5 py-3"><Badge ok={store.status==="active"}>{store.status??"Chưa rõ"}</Badge></td><td className="whitespace-nowrap px-5 py-3">{fmt(store.updated_at)}</td></tr>)}</tbody></table></div>{!online.items.length&&<p className="p-5 text-sm text-slate-500">Chưa có cửa hàng.</p>}<Pagination page={online.page} total={online.total} onPage={setOnlinePage}/></>}
          </section>
          <section id="docker" className="scroll-mt-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="rounded-xl bg-sky-50 p-3 text-sky-700"><Server size={23}/></span><div><h2 className="text-lg font-semibold">Docker Canonical</h2><p className="text-sm text-slate-500">Hạ tầng tenant · PostgreSQL · Catalog</p></div></div><Badge ok={status.health["docker-multitenant"]}>{status.health["docker-multitenant"]?"DB reachable":"Không kết nối DB"}</Badge></div>
            <div className="flex flex-wrap gap-2"><Badge ok={!!docker}>{docker?"Operator đã phản hồi":"Operator chưa sẵn sàng"}</Badge><Badge ok={!!docker?.operatorEnabled}>{docker?.operatorEnabled?"Cho phép lifecycle":"Chỉ xem"}</Badge><a href="http://127.0.0.1:5055" target="_blank" rel="noreferrer" className={button}>pgAdmin (máy local)</a><a href="http://127.0.0.1:3000/settings/stores" target="_blank" rel="noreferrer" className={button}>Tạo / sửa cửa hàng (Admin local)</a></div>
            <p className="text-xs text-slate-500">Tạo/sửa hồ sơ dùng màn hình nghiệp vụ có quyền Admin và fixed Docker mode; chế độ demo không cho ghi hồ sơ. pgAdmin chỉ trên máy Docker, không qua tunnel.</p>
            {dockerError?<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{dockerError}</p>:!docker?<p className="text-sm text-slate-500">Đang kiểm tra kết nối…</p>:<>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Field label="Tổng tenant" value={docker.total}/><Field label="Dịch vụ đang chạy (trong danh sách)" value={docker.services?docker.services.filter(s=>s.state==="running").length+"/"+docker.services.length:"—"}/><Field label="Lần kiểm tra" value={fmt(docker.checkedAt)}/></div>
              <label className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-sm text-amber-900"><input className="mt-1" type="checkbox" checked={maintenanceConsent} onChange={e=>setMaintenanceConsent(e.target.checked)}/>Tôi đã sao lưu dữ liệu demo, dừng mọi luồng ghi ngoài chế độ demo và hiểu thao tác chỉ được thực hiện khi routing đã tạm dừng, lease bằng 0.</label>
              <div className="grid gap-4 xl:grid-cols-2">{docker.items.map(t=><article key={t.storeId} className="min-w-0 rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="flex items-center gap-2"><Building2 size={17} className="shrink-0 text-slate-500"/><h3 className="break-words font-semibold"><a className="text-emerald-700 underline" href={"/control?section=store&provider=docker&storeId="+t.storeId}>{t.name??"Không có hồ sơ identity"}</a></h3></div><p className="mt-1 break-all text-xs text-slate-500">{t.storeId}</p></div><Badge ok={t.status==="ACTIVE"}>{t.status}</Badge></div>
                <dl className="mt-4 grid grid-cols-2 gap-3"><Field label="Gói / Cấu trúc" value={tierName(t.tier)+" · "+model(t.tier)}/><Field label="Trạng thái hồ sơ" value={t.businessStatus??"—"}/><Field label="Database" value={t.database}/><Field label="Schema" value={t.schema}/><Field label="Slot" value={t.slot}/><Field label="Kiểu cấp phát" value={t.assignmentKind}/></dl>
                {t.metrics?<><div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3"><Field label="Sản phẩm" value={t.metrics.products}/><Field label="Đơn hàng" value={t.metrics.orders}/><Field label="Dòng tồn kho" value={t.metrics.inventory}/></div><dl className="mt-3 grid grid-cols-2 gap-3"><Field label="PostgreSQL" value={t.metrics.postgresVersion}/><Field label="Migration" value={<Badge ok={t.metrics.migrationCount===t.expectedMigrations&&t.metrics.latestMigration===t.expectedLatest}>{t.metrics.migrationCount}/{t.expectedMigrations}</Badge>}/><Field label="Migration gần nhất" value={t.metrics.latestMigration??"—"}/><Field label="Bảng trong schema" value={t.metrics.tables}/><Field label="Dung lượng schema (có thể chia sẻ)" value={bytes(t.metrics.schemaBytes)}/><Field label="Dung lượng database (tổng)" value={bytes(t.metrics.databaseBytes)}/></dl></>:<p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Không đọc được metrics. Container có thể đang dừng hoặc schema chưa hoàn chỉnh; không suy đoán số liệu.</p>}
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">{t.actions.map(op=><button key={op} className={button} disabled={!maintenanceReady} onClick={()=>maintain(t,op)}>{labels[op]}</button>)}{!t.actions.length&&<span className="text-xs text-slate-500">Tenant cố định/chia sẻ: quản lý qua hồ sơ nghiệp vụ.</span>}</div>
              </article>)}</div>
              {!docker.items.length&&<p className="text-sm text-slate-500">Không có tenant ở trang này.</p>}
              <Pagination page={docker.page} total={docker.total} onPage={setDockerPage}/>
              <details className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-semibold">Dịch vụ Docker và cổng local</summary>{docker.services===null?<p className="mt-2 text-sm text-slate-500">Không làm được inventory dịch vụ.</p>:<div className="mt-3 grid gap-2 sm:grid-cols-2">{docker.services.map((s,i)=><div key={s.service+i} className="flex min-w-0 flex-wrap items-center justify-between gap-1 rounded-lg bg-slate-50 p-2 text-xs"><span className="break-all font-medium">{s.service}</span><Badge ok={s.state==="running"&&s.health!=="unhealthy"}>{s.health??s.state}</Badge>{s.publishedPorts.length>0&&<span className="text-slate-500">Port {s.publishedPorts.join(", ")}</span>}</div>)}</div>}</details>
            </>}
          </section>
          <RoutingAudit/>
          <section id="jobs" className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Nhật ký vận hành Docker</h2><p className="mt-1 text-xs text-slate-500">Tác vụ thất bại giữ lease để ngăn tiếp tục routing trước khi kiểm tra máy host.</p>{docker?.jobs==null?<p className="mt-3 text-sm text-slate-500">Chưa đọc được nhật ký. Cần cập nhật schema Control Plane.</p>:docker.jobs.length===0?<p className="mt-3 text-sm text-slate-500">Chưa có thao tác.</p>:<div className="mt-3 divide-y divide-slate-100">{docker.jobs.map(j=><div key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><p className="font-medium">{labels[j.action]}</p><p className="break-all text-xs text-slate-500">{j.store_id} · {fmt(j.created_at)}</p></div><Badge ok={j.state==="succeeded"}>{j.state}</Badge></div>)}</div>}</section>
        </div>
      </div>}
    </div>
  </main>;
}
