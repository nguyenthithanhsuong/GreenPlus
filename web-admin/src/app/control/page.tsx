"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

type Provider = "supabase-online" | "docker-multitenant";
type Status = {provider:Provider;version:number;paused:boolean;leases:number;health:Record<Provider,boolean>};
const providers: {id:Provider;name:string}[] = [{id:"supabase-online",name:"Supabase Online"},{id:"docker-multitenant",name:"Docker Canonical"}];

export default function ControlPage() {
  const [status,setStatus]=useState<Status|null>(null);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [otp,setOtp]=useState("");
  const [target,setTarget]=useState<Provider>("supabase-online");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const refresh=useCallback(async()=>{
    try {
      const r=await fetch("/api/control-plane",{cache:"no-store"});
      if(r.status===401){setStatus(null);return;}
      if(!r.ok)throw Error("Control database unavailable or Preview not enabled.");
      const data=await r.json() as Status;setStatus(data);
    } catch(e){setError(e instanceof Error?e.message:"Unable to refresh.");}
  },[]);
  useEffect(()=>{void refresh();},[refresh]);
  async function action(body:Record<string,unknown>){
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/control-plane",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await r.json();
      if(!r.ok)throw Error(data.error??"Action rejected");
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:"Action rejected");}
    finally{setBusy(false);setPassword("");setOtp("");}
  }
  function login(e:FormEvent){e.preventDefault();void action({action:"login",email,password,otp});}
  return <main className="min-h-screen bg-slate-100 px-4 py-10 text-slate-900">
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-semibold text-emerald-700">GreenPlus · Platform Administration</p><h1 className="text-3xl font-bold">Control Plane</h1></div>
        <Link href="/login" className="text-sm font-medium text-emerald-800 underline">Business portal login</Link>
      </header>
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Preview only. Independent administrator identity. Read-only business routing; switching does not migrate data.</p>
      {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      {!status?<form onSubmit={login} className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Control administrator sign-in</h2>
        <label className="block text-sm font-medium">Email<input className="mt-1 block w-full rounded-md border p-2" required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label className="block text-sm font-medium">Password<input className="mt-1 block w-full rounded-md border p-2" required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <label className="block text-sm font-medium">Authenticator code<input className="mt-1 block w-full rounded-md border p-2" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" value={otp} onChange={e=>setOtp(e.target.value)}/></label>
        <button disabled={busy} className="rounded-md bg-emerald-700 px-5 py-2 text-white disabled:opacity-50">Sign in</button>
      </form>:<section className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-semibold">Data providers</h2><button onClick={()=>void action({action:"logout"})} className="text-sm underline">Sign out</button></div>
        <p>Routing version <strong>{status.version}</strong> · {status.paused?"Paused / draining":"Active"} · {status.leases} in-flight requests</p>
        {providers.map(p=><label key={p.id} className="flex items-center gap-3 rounded-lg border p-4"><input type="radio" checked={target===p.id} onChange={()=>setTarget(p.id)}/><span className="flex-1 font-medium">{p.name}{status.provider===p.id?" (current)":""}</span><span className={status.health[p.id]?"text-emerald-700":"text-red-700"}>{status.health[p.id]?"DB reachable":"Not ready"}</span></label>)}
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} onClick={()=>void refresh()} className="rounded-md border px-3 py-2">Refresh</button>
          <button disabled={busy||status.paused} onClick={()=>void action({action:"pause",version:status.version})} className="rounded-md border px-3 py-2 disabled:opacity-40">Pause requests</button>
          <button disabled={busy||!status.paused||status.leases!==0||!status.health[target]} onClick={()=>{if(window.confirm("Activate the selected database? Business users must sign in again."))void action({action:"activate",version:status.version,provider:target});}} className="rounded-md bg-emerald-700 px-4 py-2 text-white disabled:opacity-40">Activate selected provider</button>
          <button disabled={busy||!status.paused||status.leases!==0||!status.health[status.provider]} onClick={()=>void action({action:"resume",version:status.version})} className="rounded-md border px-3 py-2 disabled:opacity-40">Resume current</button>
        </div>
        <p className="text-sm text-slate-600">Pause, refresh until in-flight requests reach zero, then activate. All four Preview portals must use this same Control Plane. Clear business sessions after switching.</p>
      </section>}
    </div>
  </main>;
}
