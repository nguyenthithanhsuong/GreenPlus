"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiagnosticResult } from "../../../../packages/supabase-shared/src/platform-diagnostics.mjs";

const button="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";
const panel="rounded-xl border border-slate-200 bg-white p-5";
const date=(s:string)=>new Date(s).toLocaleString("vi-VN");
const labels={pass:"Đã kiểm tra",fail:"Lỗi / không truy cập được",configured:"Chỉ cấu hình",unconfigured:"Thiếu cấu hình"};
const styles={pass:"bg-emerald-100 text-emerald-800",fail:"bg-rose-100 text-rose-800",configured:"bg-amber-100 text-amber-800",unconfigured:"bg-slate-100 text-slate-600"};
type Detail = {store?:Record<string,unknown>;metrics?:Record<string,unknown>;items?:Array<Record<string,unknown>>;services?:Array<{service:string;state:string;health:string|null;storeId:string|null}>;checkedAt:string};
function useRead<T>(url:string,interval=0){
  const [value,setValue]=useState<T|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const current=useRef<AbortController|null>(null);
  const load=useCallback(async()=>{
    if(current.current)return;
    const controller=new AbortController();current.current=controller;setBusy(true);
    try{
      const r=await fetch(url,{cache:"no-store",signal:controller.signal});
      if(!r.ok)throw Error(r.status===401?"Phiên Global Admin đã hết hạn.":"Không đọc được dữ liệu ("+r.status+").");
      const data=await r.json() as T;
      if(!controller.signal.aborted){setValue(data);setError("");}
    }catch(e){if(!controller.signal.aborted){setValue(null);setError(e instanceof Error?e.message:"Không kết nối được.");}}
    finally{if(current.current===controller){current.current=null;setBusy(false);}}
  },[url]);
  useEffect(()=>{
    void load();
    const timer=interval?window.setInterval(()=>{if(document.visibilityState==="visible")void load();},interval):undefined;
    return ()=>{current.current?.abort();current.current=null;if(timer!==undefined)clearInterval(timer);};
  },[load,interval]);
  return {value,error,busy,load};
}
function Header({title,busy,load}:{title:string;busy:boolean;load:()=>Promise<void>}){
  return <div className="flex flex-wrap items-center justify-between gap-3"><div><a href="/control" className="text-sm font-medium text-emerald-700">← Tổng quan</a><h2 className="mt-1 text-xl font-bold">{title}</h2></div><button className={button} disabled={busy} onClick={()=>void load()}>{busy?"Đang kiểm tra…":"Làm mới"}</button></div>;
}
const fieldLabels:Record<string,string>={store_id:"ID",storeId:"ID",name:"Tên cửa hàng",city:"Thành phố",status:"Trạng thái",updated_at:"Cập nhật",businessStatus:"Hồ sơ",tier:"Gói",slot:"Slot",boundAt:"Thời điểm liên kết",assignmentKind:"Cấp phát",database:"Database",schema:"Schema",expectedMigrations:"Migration dự kiến",expectedLatest:"Migration mới nhất dự kiến",postgresVersion:"PostgreSQL",databaseBytes:"Dung lượng DB (byte, tổng)",schemaBytes:"Dung lượng schema (byte, có thể chia sẻ)",tables:"Số bảng",migrationCount:"Migration đã áp dụng",latestMigration:"Migration mới nhất đã áp dụng",products:"Sản phẩm",orders:"Đơn hàng",inventory:"Dòng tồn kho",audit_logs:"Audit events",projectedStatus:"Trạng thái projection"};
function Fields({data}:{data:Record<string,unknown>}){
  return <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(data).filter(([key])=>fieldLabels[key]).map(([key,value])=><div key={key}><dt className="text-xs text-slate-500">{fieldLabels[key]}</dt><dd className="mt-1 break-all text-sm font-semibold">{value==null?"Không đọc được / chưa có":String(value)}</dd></div>)}</dl>;
}
export function StoreDetail({provider,storeId}:{provider:"online"|"docker";storeId:string}){
  const {value,error,busy,load}=useRead<Detail>("/api/control-plane?view="+provider+"-store&storeId="+encodeURIComponent(storeId),20000);
  const store=provider==="online"?value?.store:value?.items?.[0];
  const metrics=provider==="online"?value?.metrics:store?.metrics as Record<string,unknown>|null|undefined;
  return <div className="space-y-4"><Header title={provider==="online"?"Chi tiết cửa hàng Supabase":"Chi tiết tenant Docker"} busy={busy} load={load}/>
    {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
    {value&&!store&&<p className={panel}>Không tìm thấy cửa hàng trong provider này.</p>}
    {store&&<><section className={panel}><h3 className="mb-4 font-semibold">Hồ sơ & cấu trúc</h3><Fields data={store}/></section><section className={panel}><h3 className="mb-4 font-semibold">Metrics tại nguồn</h3>{metrics?<Fields data={metrics}/>:<p>Không đọc được metrics.</p>}<p className="mt-4 text-xs text-slate-500">Cập nhật: {value&&date(value.checkedAt)} · Làm mới theo chu kỳ 20 giây.</p></section>
    {provider==="docker"&&<section className={panel}><h3 className="mb-4 font-semibold">Dịch vụ tenant</h3>{value?.services?.filter(s=>s.storeId===storeId).map(s=><div key={s.service} className="border-b py-2 text-sm">{s.service} · {s.state} · {s.health??"Không có healthcheck"}</div>)}<p className="mt-3 text-sm text-slate-500">Tenant shared dùng dịch vụ chung. Thao tác bảo trì tại <a className="underline" href="/control#docker">Docker</a>.</p></section>}</>}
  </div>;
}

export function ServiceDiagnostics(){
  const {value,error,busy,load}=useRead<{results:DiagnosticResult[];checkedAt:string;attempts?:{id:string;actor:string;kind:string;created_at:string}[]|null;infrastructure?:{services?:{service:string;state:string;health:string|null}[];resources?:{service:string;cpuPercent:number|null;memoryPercent:number|null;memoryUsage:string|null;checkedAt:string}[]}}>("/api/control-plane?view=diagnostics");
  const [level,setLevel]=useState("high"),[pending,setPending]=useState(false),[result,setResult]=useState<Record<string,unknown>|null>(null),[testError,setTestError]=useState("");
  async function test(action:string){
    setPending(true);setResult(null);setTestError("");
    try{
      const r=await fetch("/api/control-plane",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,level})});
      const data=await r.json();
      if(!r.ok)throw Error(data.error||"Kiểm thử thất bại");
      setResult(data);
    }catch(e){setTestError(e instanceof Error?e.message:"Kiểm thử thất bại.");}
    finally{setPending(false);}
  }
  return <div className="space-y-4"><Header title="Kiểm thử dịch vụ & kết nối" busy={busy} load={load}/>
    <p className="text-sm text-slate-600">Kiểm tra trực tiếp từ server Admin, độc lập với provider đang được chọn. Không gửi log, gọi LLM hoặc ghi dữ liệu nghiệp vụ khi làm mới.</p>
    {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{value?.results.map(r=><article className={panel} key={r.id}><h3 className="font-semibold">{r.label}</h3><p className={"my-2 inline-block rounded-full px-2 py-1 text-xs font-semibold "+styles[r.status]}>{labels[r.status]}</p><p className="break-words text-xs text-slate-600">{r.detail}</p><p className="mt-2 text-xs text-slate-500">{r.latencyMs===null?"—":r.latencyMs+" ms"} · {date(r.checkedAt)}</p></article>)}</div>
    <section className={panel}><h3 className="mb-3 font-semibold">Docker · Container metrics</h3>{value?.infrastructure?.services?.length?<div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr><th>Dịch vụ</th><th>Trạng thái</th><th>CPU</th><th>RAM</th></tr></thead><tbody>{value.infrastructure.services.map((s,i)=>{const m=value.infrastructure?.resources?.find(x=>x.service===s.service);return <tr key={s.service+i} className="border-t"><td className="py-2">{s.service}</td><td>{s.state} · {s.health??"—"}</td><td>{m?.cpuPercent==null?"—":m.cpuPercent+"%"}</td><td>{m?.memoryUsage??"—"} {m?.memoryPercent!=null?"("+m.memoryPercent+"%)":""}</td></tr>;})}</tbody></table></div>:<p className="text-sm text-slate-500">Không lấy được inventory.</p>}<p className="mt-2 text-xs text-slate-500">Snapshot theo lần kiểm tra, tối đa 40 container đang chạy thuộc inventory. Dấu — nghĩa là không đo được.</p></section>
    <section className={panel}><h3 className="font-semibold">AI Chat · Synthetic test</h3><p className="my-2 text-sm text-slate-600">Câu hỏi: Mã kiểm thử GreenPlus là gì? Dùng một FAQ giả lập, không đọc dữ liệu khách. High chỉ xác minh model nếu mode là hybrid_rag_llm.</p><div className="flex flex-wrap gap-2"><select className={button} value={level} onChange={e=>setLevel(e.target.value)}>{["low","medium","high"].map(l=><option key={l}>{l}</option>)}</select><button disabled={pending} className={button} onClick={()=>void test("test-ai")}>Gửi câu hỏi thử</button></div></section>
    <section className={panel}><h3 className="font-semibold">Better Stack · Gửi log thử</h3><p className="my-2 text-sm text-slate-600">Gửi một log synthetic thực tới nguồn cấu hình. HTTP 202 xác nhận tiếp nhận, không xác nhận đã xuất hiện trên dashboard.</p><button disabled={pending} className={button} onClick={()=>{if(window.confirm("Gửi 1 log kiểm thử đến Better Stack?"))void test("test-better-stack");}}>Gửi log thử</button></section>
    {testError&&<p role="alert" className="text-sm text-rose-700">{testError}</p>}
    {result&&<section className={panel}><h3 className="mb-2 font-semibold">Phản hồi kiểm thử</h3><pre className="whitespace-pre-wrap break-all text-sm">{JSON.stringify(result,null,2)}</pre></section>}
    <section className={panel}><h3 className="mb-2 font-semibold">Audit · Yêu cầu kiểm thử</h3><p className="mb-2 text-xs text-slate-500">20 lần yêu cầu gần nhất đã được chấp nhận, không phải xác nhận kiểm thử thành công.</p>{value?.attempts==null?<p className="text-sm text-slate-500">Chưa đọc được nhật ký kiểm thử; kiểm tra diagnostics.sql.</p>:value.attempts.map(a=><div className="border-t py-2 text-xs" key={a.id}>{a.kind} · {date(a.created_at)} · <span className="break-all">{a.actor}</span></div>)}</section>
    <p className="text-xs text-slate-500">CPU/RAM chỉ là snapshot Docker, không phải chuỗi lịch sử. Sentry/Vercel kiểm tra quyền đọc project; truy cập dashboard tương ứng để xem logs, traces và metrics đầy đủ.</p>
  </div>;
}
export function RoutingAudit(){
  const {value,error,busy,load}=useRead<{items:{id:number;actor:string;operation:string;from_provider:string;to_provider:string;version:number;created_at:string}[]}>("/api/control-plane?view=routing-audit",15000);
  return <section className={panel}><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Audit định tuyến</h2><button className={button} disabled={busy} onClick={()=>void load()}>Làm mới</button></div><p className="my-2 text-xs text-slate-500">50 sự kiện gần nhất từ Control Plane · tự đọc lại mỗi 15 giây.</p>{error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}{value?.items.map(row=><div key={row.id} className="border-t py-2 text-sm"><p className="font-semibold">{row.operation} · {row.from_provider} → {row.to_provider}</p><p className="break-all text-xs text-slate-500">Actor {row.actor} · v{row.version} · {date(row.created_at)}</p></div>)}{value?.items.length===0&&<p className="text-sm text-slate-500">Chưa có sự kiện.</p>}</section>;
}

type DatabaseSnapshot = {service:string;database:string;checkedAt:string;metrics:null|{postgresVersion:string;databaseBytes:number;connections:number;maxConnections:number;activeConnections:number;commits:number;rollbacks:number;blocksRead:number;blocksHit:number;tempBytes:number;deadlocks:number;statsReset:string|null}};
type CatalogPressure = {scope:string;limitPerMinute:number;windowSeconds:number;checkedAt:string;tenants:{storeId:string;databaseKey:string;accepted:number;rejected:number;failures:number;p95Ms:number|null;samples:number;windowStartedAt:string;windowActive:boolean;pressureWarning:boolean}[]};
type MetricsSnapshot = {page:number;total:number;checkedAt:string;services:{service:string;state:string;health:string|null}[]|null;resources:{service:string;cpuPercent:number|null;memoryUsage:string|null;memoryPercent:number|null;networkIO:string|null;blockIO:string|null;pids:number|null}[]|null;databases:DatabaseSnapshot[]|null;pressure:CatalogPressure|null;items:{storeId:string;name:string|null}[]};
const measure=(n:number|null|undefined,suffix="")=>n==null?"—":n.toLocaleString("vi-VN")+suffix;
export function DockerPressureMetrics(){
  const [page,setPage]=useState(0);
  const {value,error,busy,load}=useRead<MetricsSnapshot>("/api/control-plane?view=docker-metrics&page="+page,15000);
  const data=value?.page===page?value:null;
  const pressure=data?.pressure;
  return <div className="space-y-4"><Header title="Docker · Metrics & tải theo tenant" busy={busy} load={load}/>
    <p className="text-sm text-slate-600">Snapshot mỗi 15 giây khi tab hiển thị. Dữ liệu từ host Docker; không suy diễn chỉ số bị thiếu. Số liệu PostgreSQL dưới đây là tổng theo database, không phải chi phí riêng của tenant.</p>
    {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
    <section className={panel}><h3 className="mb-3 font-semibold">Tenant catalogue · Rate limiting</h3>
      {!pressure?<p>Chưa đọc được bộ đếm Gateway.</p>:<>
        <p className="text-sm">Giới hạn đang áp dụng: {pressure.limitPerMinute?pressure.limitPerMinute+" request/tenant/phút":"Tắt"} · public catalog · {date(pressure.checkedAt)}</p>
        <p className="my-2 text-xs text-slate-500">Thay đổi ngưỡng bằng GREENPLUS_DEMO_CATALOG_RPM trên host, rồi recreate Gateway. Bộ đếm theo tiến trình; không phải quota phân tán toàn hệ thống.</p>
        <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead><tr><th>Tenant / database key</th><th>Đã nhận</th><th>429</th><th>5xx</th><th>p95 RPC (ms)</th><th>Cảnh báo</th></tr></thead><tbody>
          {pressure.tenants.map(t=><tr key={t.storeId} className="border-t"><td className="break-all py-2"><div>{data?.items.find(x=>x.storeId===t.storeId)?.name??t.storeId}</div><div className="text-xs text-slate-500">{t.databaseKey} · {date(t.windowStartedAt)}</div></td><td>{t.accepted}</td><td>{t.rejected}</td><td>{t.failures}</td><td>{measure(t.p95Ms)} ({t.samples} mẫu)</td><td>{!t.windowActive?"Cửa sổ cũ":t.pressureWarning?<span className="rounded bg-amber-100 px-2 py-1 text-amber-900">Vượt quota · nguy cơ tải</span>:"Chưa vượt quota"}</td></tr>)}
        </tbody></table></div>
        {!pressure.tenants.length&&<p className="text-sm text-slate-500">Chưa có request public catalog được ghi nhận.</p>}
        <p className="mt-2 text-xs text-slate-500">Cảnh báo vượt quota không chứng minh Noisy Neighbor. So sánh p95 của tenant B trước/trong tải A và CPU/RAM/connection của DB chung trước khi kết luận.</p>
      </>}
    </section>
    <section className={panel}><h3 className="mb-3 font-semibold">PostgreSQL · Database-level metrics</h3>
      {!data?.databases?<p>Chưa đọc được PostgreSQL snapshots.</p>:<div className="space-y-3">{data.databases.map(d=><article key={d.service+"/"+d.database} className="rounded-lg border border-slate-200 p-3"><h4 className="break-all font-semibold">{d.database}</h4><p className="break-all text-xs text-slate-500">{d.service} · {date(d.checkedAt)}</p>{!d.metrics?<p>Không truy cập được DB.</p>:<dl className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        {Object.entries({PostgreSQL:d.metrics.postgresVersion,"Dung lượng":measure(Math.round(d.metrics.databaseBytes/1048576)," MiB"),"Connection":d.metrics.connections+" / "+d.metrics.maxConnections,"Active queries":d.metrics.activeConnections,"Commit":d.metrics.commits,"Rollback":d.metrics.rollbacks,"Block read":d.metrics.blocksRead,"Cache hit":d.metrics.blocksHit,"Temp bytes":d.metrics.tempBytes,"Deadlock":d.metrics.deadlocks,"Reset statistics":d.metrics.statsReset??"—"}).map(([name,v])=><div key={name}><dt className="text-xs text-slate-500">{name}</dt><dd className="break-all font-medium">{String(v)}</dd></div>)}
      </dl>}</article>)}</div>}
      <p className="mt-2 text-xs text-slate-500">Các bộ đếm tích lũy từ lần reset statistics. Catalog và fixed DB luôn hiển thị; database Enterprise động theo trang tenant. Không phải IOPS tức thời.</p>
    </section>
    <section className={panel}><h3 className="mb-3 font-semibold">Docker · Container metrics</h3>
      {!data?.services?<p>Chưa đọc được inventory.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead><tr><th>Service</th><th>State</th><th>CPU</th><th>RAM</th><th>Network I/O</th><th>Block I/O</th><th>PIDs</th></tr></thead><tbody>{data.services.map(s=>{const m=data.resources?.find(x=>x.service===s.service);return <tr className="border-t" key={s.service}><td className="break-all py-2">{s.service}</td><td>{s.state} · {s.health??"—"}</td><td>{measure(m?.cpuPercent,"%")}</td><td>{m?.memoryUsage??"—"} ({measure(m?.memoryPercent,"%")})</td><td>{m?.networkIO??"—"}</td><td>{m?.blockIO??"—"}</td><td>{measure(m?.pids)}</td></tr>;})}</tbody></table></div>}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm"><button className={button} disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>Trước</button><span>Trang tenant {page+1} · {data?.total??"—"} tenant</span><button className={button} disabled={!data||busy||(page+1)*10>=data.total} onClick={()=>setPage(p=>p+1)}>Sau</button></div>
      <p className="mt-2 text-xs text-slate-500">Tối đa 40 container chạy thuộc inventory theo trang, Network/Block I/O là tổng từ Docker stats.</p>
    </section>
  </div>;
}
