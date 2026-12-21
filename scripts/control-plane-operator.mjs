// Narrow, host-side management adapter. Never accepts SQL, command lines, paths or container names from HTTP.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { canonicalRoute, dynamicTarget, TARGETS, UUID } from '../docker/three-tier/canonical/contract.mjs';
import { dynamicMigrationPlan } from './three-tier-full-schema.mjs';
import { controlConfig, controlRpc } from '../packages/supabase-shared/src/control-plane.mjs';
import { canonicalInfrastructure, canonicalResourceSnapshot } from './canonical-infrastructure.mjs';

const execute = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
const catalog = {service:'greenplus-three-tier-catalog-db-1',db:'greenplus_catalog',compose:'catalog-db'};
const shared = {service:'greenplus-three-tier-full-shared-db-1',db:'greenplus_full_shared',compose:'full-shared-db'};
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const equal = (a,b) => hex(a) && hex(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const quote = x => "'" + x.replaceAll("'","''") + "'";
const validId = x => typeof x === 'string' && UUID.test(x) && x === x.toLowerCase();
const fail = (status,message) => Object.assign(Error(message),{status});
const opts = {timeout:6500,maxBuffer:1024*1024,windowsHide:true};
const keyHeaders = key => ({apikey:key,...(key.startsWith('sb_secret_')||key.startsWith('sb_publishable_')?{}:{Authorization:'Bearer '+key})});

export function operatorTarget(row) {
  if (!validId(row?.store_id) || !['ACTIVE','SUSPENDED','PROVISIONED'].includes(row.status)) throw Error('Invalid registry entry');
  const route = canonicalRoute({...row,status:'ACTIVE'},row.store_id);
  const fixed = TARGETS[route.databaseKey];
  const dynamic = row.slot === row.tier+'_'+row.store_id.replaceAll('-','') && ['pro','enterprise'].includes(row.tier);
  const target = fixed ? {service:'greenplus-three-tier-'+fixed.service+'-1',db:fixed.db,compose:fixed.service} :
    {...dynamicTarget(row.store_id,row.tier),tenant:row.store_id};
  return {...target,schema:route.schema,assignmentKind:dynamic?'dynamic':row.tier==='regular'?'shared':'fixed'};
}

async function owner(target, run) {
  const {stdout} = await run('docker',['inspect','--format','{{json .Config.Labels}} {{json .State.Running}}',target.service],opts);
  const split=stdout.trim().lastIndexOf(' ');
  const labels=JSON.parse(stdout.slice(0,split));
  if (labels?.['com.docker.compose.project']!=='greenplus-three-tier' ||
      (target.tenant ? labels['com.greenplus.canonical-tenant']!==target.tenant||labels['com.greenplus.canonical-kind']!=='db'
        : labels['com.docker.compose.service']!==target.compose) || stdout.trim().slice(split+1)!=='true') throw Error('Database container unavailable');
}

async function sql(target, query, run) {
  await owner(target,run);
  const {stdout}=await run('docker',['exec','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=4000 -c lock_timeout=1000',
    target.service,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',target.db,'-c',query],opts);
  return JSON.parse(stdout.trim());
}

async function ensureLocal(env,run) {
  const {stdout}=await run('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],opts);
  if (!/^(unix:\/\/|npipe:\/\/)/.test(env.DOCKER_HOST||stdout.trim())) throw Error('Local Docker required');
}

export async function operatorActor(token,env,fetcher=fetch) {
  if(typeof token!=='string'||token.length>8192) return null;
  try {
    const {base,key}=controlConfig(env), anon=env.GREENPLUS_CONTROL_PLANE_ANON_KEY;
    if(!anon||anon===key) return null;
    const headers={apikey:anon,Authorization:'Bearer '+token};
    const auth=await fetcher(base+'/auth/v1/user',{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!auth.ok)return null;
    const user=await auth.json(), claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
    const now=Date.now()/1000;
    if(!validId(user.id)||claims.sub!==user.id||claims.aal!=='aal2'||!Number.isFinite(claims.exp)||claims.exp<=now||
       !Number.isFinite(claims.iat)||claims.iat>now+30||now-claims.iat>900)return null;
    const res=await fetcher(base+'/rest/v1/gp_cp_admins?select=user_id&enabled=eq.true&user_id=eq.'+user.id,
      {headers:keyHeaders(key),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!res.ok)return null;
    const rows=await res.json();
    return Array.isArray(rows)&&rows.length===1&&rows[0].user_id===user.id?user.id:null;
  }catch{return null;}
}

async function registry(run, where='') {
  return sql(catalog,`SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,tier,slot,status,bound_at FROM canonical_catalog.tenant_registry ${where} ORDER BY store_id) t`,run);
}

export function metricSql(row,target) {
  if (!validId(row.store_id)||!/^(public|pro_a|pro_b|pro_[a-f0-9]{32})$/.test(target.schema)) throw Error('Invalid tenant metric scope');
  const s='"'+target.schema+'"', id=quote(row.store_id)+'::uuid';
  const ledger=target.assignmentKind==='dynamic'?'dynamic_schema_migrations':'schema_migrations';
  return `SELECT json_build_object('postgresVersion',current_setting('server_version'),'databaseBytes',pg_database_size(current_database()),
    'schemaBytes',(SELECT coalesce(sum(pg_total_relation_size(c.oid)),0) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${quote(target.schema)} AND c.relkind IN ('r','m')),
    'tables',(SELECT count(*) FROM information_schema.tables WHERE table_schema=${quote(target.schema)} AND table_type='BASE TABLE'),
    'migrationCount',(SELECT count(*) FROM greenplus_meta.${ledger} WHERE scope=${quote(target.schema)}),
    'latestMigration',(SELECT max(migration) FROM greenplus_meta.${ledger} WHERE scope=${quote(target.schema)}),
    'products',(SELECT count(*) FROM ${s}.products WHERE store_id=${id}),
    'orders',(SELECT count(*) FROM ${s}.orders WHERE store_id=${id}),
    'inventory',(SELECT count(*) FROM ${s}.inventory WHERE store_id=${id}),
    'projectedStatus',(SELECT status FROM ${s}.stores WHERE store_id=${id}))`;
}

// Database-wide counters; never attribute a shared database's activity to one tenant.
export const databaseMetricSql = `SELECT json_build_object(
 'postgresVersion',current_setting('server_version'),'databaseBytes',pg_database_size(current_database()),
 'connections',numbackends,'maxConnections',current_setting('max_connections')::integer,
 'activeConnections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid()),
 'commits',xact_commit,'rollbacks',xact_rollback,'blocksRead',blks_read,'blocksHit',blks_hit,
 'tempBytes',temp_bytes,'deadlocks',deadlocks,'statsReset',stats_reset)
 FROM pg_stat_database WHERE datname=current_database()`;

export async function databaseSnapshots(rows,run){
  const targets=[catalog,...Object.values(TARGETS).map(t=>({service:'greenplus-three-tier-'+t.service+'-1',db:t.db,compose:t.service})),
    ...rows.map(operatorTarget)];
  const unique=new Map(targets.map(t=>[t.service+'/'+t.db,t]));
  return Promise.all([...unique.values()].map(async target=>{
    // Allowlisted by owner() and read-only SQL; no caller-selected command or database.
    const metrics=await sql(target,databaseMetricSql,run).catch(()=>null);
    return {service:target.service,database:target.db,metrics,checkedAt:new Date().toISOString()};
  }));
}
async function pressureSnapshot(env,fetcher){
  const key=env.CANONICAL_GATEWAY_KEY||env.GREENPLUS_CANONICAL_GATEWAY_KEY;
  if(!hex(key))return null;
  try{
    const r=await fetcher('http://127.0.0.1:4200/internal/catalog-pressure',{headers:{'x-greenplus-canonical-key':key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)});
    return r.ok?await r.json():null;
  }catch{return null;}
}

export function actionAllowed(row,action) {
  const target=operatorTarget(row);
  if(target.assignmentKind!=='dynamic')return false;
  return action==='suspend'&&row.status==='ACTIVE' ||
    action==='upgrade'&&['SUSPENDED','PROVISIONED'].includes(row.status) ||
    action==='activate'&&['SUSPENDED','PROVISIONED'].includes(row.status);
}

async function inventory(run,env,fetcher,operatorEnabled,page,storeId,includeResources=false) {
  const all=await registry(run,storeId?'WHERE store_id='+quote(storeId)+'::uuid':'');
  const rows=all.slice(page*10,page*10+10);
  let stores=[];
  if(rows.length)stores=await sql(shared,`SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,name,status FROM gp_control.stores WHERE store_id IN (${rows.map(r=>{if(!validId(r.store_id))throw Error('Invalid ID');return quote(r.store_id)}).join(',')})) t`,run);
  const expectedPlan=dynamicMigrationPlan('public');
  const items=await Promise.all(rows.map(async row=>{
    const target=operatorTarget(row), store=stores.find(s=>s.store_id===row.store_id);
    let metrics=null;
    try {metrics=await sql(target,metricSql(row,target),run);} catch {}
    return {storeId:row.store_id,name:store?.name??null,businessStatus:store?.status??null,tier:row.tier,slot:row.slot,
      status:row.status,boundAt:row.bound_at,assignmentKind:target.assignmentKind,database:target.db,schema:target.schema,
      metrics,expectedMigrations:expectedPlan.length,expectedLatest:expectedPlan.at(-1)?.name,
      actions:['suspend','upgrade','activate'].filter(a=>actionAllowed(row,a))};
  }));
  const services=await canonicalInfrastructure(items,run).catch(()=>null);
  let jobs=null;
  try{
    const {base,key}=controlConfig(env);
    const r=await fetcher(base+'/rest/v1/gp_cp_maintenance?select=id,store_id,action,state,created_at,finished_at&order=created_at.desc&limit=20',
       {headers:keyHeaders(key),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
    if(r.ok)jobs=await r.json();
  }catch{}
  const [resources,databases,pressure]=includeResources?await Promise.all([
    services?canonicalResourceSnapshot(services,run).catch(()=>null):null,
    databaseSnapshots(rows,run).catch(()=>null),pressureSnapshot(env,fetcher),
  ]):[null,null,null];
  return {items,total:all.length,page,services,resources,databases,pressure,jobs,operatorEnabled:operatorEnabled&&Array.isArray(jobs),checkedAt:new Date().toISOString()};
}

async function readAction(req){
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>4096)throw fail(413,'Payload too large');chunks.push(chunk);}
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw fail(415,'JSON required');
  let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(400,'Invalid JSON');}
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['action','storeId','version','confirmed'].includes(k))||
    !validId(value.storeId)||!['suspend','upgrade','activate'].includes(value.action)||!Number.isSafeInteger(value.version)||value.version<1||value.confirmed!==true)throw fail(400,'Invalid maintenance request');
  return value;
}

export function createControlOperator({identityKey,env=process.env,run=execute,fetcher=fetch}={}){
  const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  return async(req,res,url)=>{
    try{
      if(!equal(req.headers['x-greenplus-identity-key'],identityKey))return send(res,401,{error:'Unauthorized'});
      const actor=await operatorActor(req.headers['x-greenplus-control-token'],env,fetcher);
      if(!actor)return send(res,403,{error:'Global admin required'});
      await ensureLocal(env,run);
      const enabled=env.GREENPLUS_CONTROL_PLANE_OPERATOR==='true';
      if(url.pathname==='/v1/operator/inventory'&&req.method==='GET'){
        const pageRaw=url.searchParams.get('page')??'0';
        if(!/^\d{1,4}$/.test(pageRaw)||[...url.searchParams.keys()].some(k=>!['page','storeId','resources'].includes(k)))throw fail(400,'Invalid page');
        const storeId=url.searchParams.get('storeId');
        if(storeId!==null&&(!validId(storeId)||pageRaw!=='0'))throw fail(400,'Invalid store ID');
        const resources=url.searchParams.get('resources');
        if(resources!==null&&resources!=='1')throw fail(400,'Invalid resource option');
        return send(res,200,await inventory(run,env,fetcher,enabled,Number(pageRaw),storeId,resources==='1'));
      }
      if(url.pathname!=='/v1/operator/action'||req.method!=='POST'||url.search)throw fail(404,'Not found');
      if(!enabled)throw fail(403,'Local maintenance not enabled');
      const input=await readAction(req);
      const rows=await registry(run,'WHERE store_id='+quote(input.storeId)+'::uuid');
      if(rows.length!==1||!actionAllowed(rows[0],input.action))throw fail(409,'Operation unavailable for this tenant');
      const row=rows[0];
      const job=await controlRpc('gp_cp_maintenance_begin',{p_actor:actor,p_version:input.version,p_store:input.storeId,p_action:input.action},env,fetcher);
      if(!validId(job?.id))throw fail(409,'Pause and drain routing before maintenance');
      // Persisted lease fences resume/activate even if the HTTP request disconnects.
      // No client-supplied arguments except a validated UUID; tier comes from the catalog.
      void (async()=>{
        try{
          const script=input.action==='suspend'?'three-tier-canonical.mjs':'three-tier-canonical-dynamic.mjs';
          const args=[input.action,'--store='+input.storeId,...(input.action==='suspend'?[]:['--tier='+row.tier]),'--apply'];
          await run(process.execPath,[resolve(root,'scripts',script),...args],{cwd:root,env,windowsHide:true,timeout:180000,maxBuffer:2*1024*1024});
          const after=await registry(run,'WHERE store_id='+quote(input.storeId)+'::uuid');
          if(after.length!==1||after[0].status!==(input.action==='activate'?'ACTIVE':input.action==='suspend'?'SUSPENDED':row.status))throw Error('Lifecycle readback failed');
          await controlRpc('gp_cp_maintenance_finish',{p_id:job.id,p_success:true},env,fetcher);
        }catch{
          // A timed-out child can still be alive. Keep the lease on failure; operator must verify before recovery.
          await controlRpc('gp_cp_maintenance_finish',{p_id:job.id,p_success:false},env,fetcher).catch(()=>{});
        }
      })();
      send(res,202,{id:job.id,state:'running'});
    }catch(e){send(res,e.status||503,{error:e.status?e.message:'Docker operator unavailable'});}
  };
}
