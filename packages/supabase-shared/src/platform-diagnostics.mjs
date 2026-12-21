// Independent, read-only probes. Results contain no upstream bodies, credentials or URLs.
const keyHeaders = key => ({apikey:key,...(key.startsWith('sb_')?{}:{Authorization:'Bearer '+key})});
const enc = encodeURIComponent;
function origin(value) {
  const u = new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||!u.hostname.endsWith('.supabase.co'))throw Error('INVALID_CONFIG');
  return u.origin;
}
export async function platformDiagnostics(env=process.env,fetcher=fetch,extra={}) {
  const tasks=[];
  const task=(id,label,keys,run)=>tasks.push({id,label,keys,run});
  const request=async(url,headers={},validate)=> {
    const res=await fetcher(url,{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok){void res.body?.cancel().catch(()=>{});throw Error('HTTP_'+res.status);}
    if(validate){if(!validate(await res.json()))throw Error('INVALID_RESPONSE');}
    else void res.body?.cancel().catch(()=>{});
  };
  const business=()=>origin(env.NEXT_PUBLIC_SUPABASE_URL);
  task('online-db','Supabase · Business REST',['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'],()=>request(business()+'/rest/v1/stores?select=store_id&limit=0',keyHeaders(env.SUPABASE_SERVICE_ROLE_KEY),x=>Array.isArray(x)&&x.length===0));
  task('online-auth','Supabase · Auth',['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY'],()=>request(business()+'/auth/v1/health',keyHeaders(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)));
  task('online-storage','Supabase · Storage',['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'],()=>request(business()+'/storage/v1/bucket',keyHeaders(env.SUPABASE_SERVICE_ROLE_KEY),Array.isArray));
  task('online-audit','Supabase · Audit table',['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'],()=>request(business()+'/rest/v1/audit_logs?select=id&limit=0',keyHeaders(env.SUPABASE_SERVICE_ROLE_KEY),x=>Array.isArray(x)&&x.length===0));
  task('control-db','Control Plane · Routing audit',['GREENPLUS_CONTROL_PLANE_URL','GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY'],()=>request(origin(env.GREENPLUS_CONTROL_PLANE_URL)+'/rest/v1/gp_cp_audit?select=id&limit=0',keyHeaders(env.GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY),x=>Array.isArray(x)&&x.length===0));
  for(const app of ['ADMIN','MANAGER','CLIENT','SHIPPER']){
    task('sentry-'+app.toLowerCase(),'Sentry · '+app,['SENTRY_AUTH_TOKEN','SENTRY_ORG','SENTRY_PROJECT_'+app],()=>request('https://sentry.io/api/0/projects/'+enc(env.SENTRY_ORG)+'/'+enc(env['SENTRY_PROJECT_'+app])+'/',{Authorization:'Bearer '+env.SENTRY_AUTH_TOKEN},x=>!!x?.id&&!!x?.slug));
    task('vercel-'+app.toLowerCase(),'Vercel · '+app,['VERCEL_TOKEN','VERCEL_PROJECT_'+app],()=>request('https://api.vercel.com/v9/projects/'+enc(env['VERCEL_PROJECT_'+app])+(env.VERCEL_TEAM_ID?'?teamId='+enc(env.VERCEL_TEAM_ID):''),{Authorization:'Bearer '+env.VERCEL_TOKEN},x=>!!x?.id));
  }
  for(const [id,value] of Object.entries(extra))task(id,value.label,[],value.run);
  const results=await Promise.all(tasks.map(async({id,label,keys,run})=>{
    const checkedAt=new Date().toISOString(), start=Date.now();
    const missing=keys.filter(k=>!env[k]?.trim());
    if(missing.length)return {id,label,status:'unconfigured',detail:missing.join(', '),checkedAt,latencyMs:null};
    try{await run();return {id,label,status:'pass',detail:'Read-only probe OK',checkedAt,latencyMs:Date.now()-start};}
    catch(e){const code=/^(HTTP_\d{3}|INVALID_RESPONSE|INVALID_CONFIG|UNAVAILABLE)$/.test(e?.message)?e.message:e?.name==='TimeoutError'?'TIMEOUT':'UNAVAILABLE';return {id,label,status:'fail',detail:code,checkedAt,latencyMs:Date.now()-start};}
  }));
  const configured=(id,label,keys,detail)=>results.push({id,label,status:keys.every(k=>!!env[k]?.trim())?'configured':'unconfigured',detail,checkedAt:new Date().toISOString(),latencyMs:null});
  configured('better-stack','Better Stack · Ingest',['BETTER_STACK_SOURCE_TOKEN','BETTER_STACK_URL'],'Ingest chưa được kiểm chứng; dùng nút gửi một log thử.');
  configured('realtime','Supabase Realtime',['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY'],'Không xác minh WebSocket; Activity Feed dùng SSE/polling từ audit database.');
  configured('oauth','Google OAuth',['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET'],'Chưa thực hiện đăng nhập OAuth.');
  return results;
}
export async function testBetterStack(env=process.env,fetcher=fetch) {
  const u=new URL(env.BETTER_STACK_URL);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||! /^(?:[a-z0-9-]+\.)*betterstack(?:data)?\.com$/i.test(u.hostname)||!env.BETTER_STACK_SOURCE_TOKEN)throw Error('INVALID_CONFIG');
  const id=crypto.randomUUID();
  const res=await fetcher(u.toString(),{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+env.BETTER_STACK_SOURCE_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({message:'GreenPlus admin synthetic connectivity test',level:'INFO',context:{kind:'synthetic',probe_id:id}})});
  void res.body?.cancel().catch(()=>{});
  if(res.status!==202)throw Error('UNAVAILABLE');
  return {id,status:'accepted',checkedAt:new Date().toISOString()};
}
