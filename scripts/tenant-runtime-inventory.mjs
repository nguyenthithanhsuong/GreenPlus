/** Local-only, read-only inventory and explicit reversible orphan stop. */
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonicalRoute,dynamicTarget,UUID} from '../docker/three-tier/canonical/contract.mjs';
const project='greenplus-three-tier';
const catalog=project+'-catalog-db-1', shared=project+'-full-shared-db-1';
export function docker(args){return execFileSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}).trim();}
export function assertLocal(run=docker){if(!/^(unix:\/\/|npipe:\/\/)/.test(process.env.DOCKER_HOST||run(['context','inspect','--format','{{.Endpoints.docker.Host}}'])))throw Error('Local Docker context required');}
function rows(run,container,db,sql){return JSON.parse(run(['exec',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,'-c',sql]));}
export function registry(run=docker){return rows(run,catalog,'greenplus_catalog',"SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,tier,slot,status FROM canonical_catalog.tenant_registry ORDER BY store_id)t;");}
export function dynamicResources(row){
 if(row.status!=='ACTIVE')return [];
 canonicalRoute(row,row.store_id);
 if(!/^pro_[a-f0-9]{32}$|^enterprise_[a-f0-9]{32}$/.test(row.slot))return [];
 const p=dynamicTarget(row.store_id,row.tier);
 return [...(row.tier==='enterprise'?[{name:p.service,kind:'db'}]:[]),{name:p.rest,kind:'rest'}].map(x=>({...x,storeId:row.store_id}));
}
export function ownedDynamic(meta,resource){
 const l=meta?.Config?.Labels??{};
 return meta?.Name==='/'+resource.name&&l['com.docker.compose.project']===project&&l['com.greenplus.canonical-tenant']===resource.storeId&&l['com.greenplus.canonical-kind']===resource.kind;
}
function inspect(run,name){return JSON.parse(run(['container','inspect',name]))[0];}
export function resumeDynamic(rows,run=docker){
 for(const row of rows)for(const r of dynamicResources(row)){
   const m=inspect(run,r.name);
   if(!ownedDynamic(m,r))throw Error('Dynamic resource ownership mismatch: '+r.name);
   if(!m.State.Running){run(['start',r.name]);console.log('[START] '+r.name);}
 }
}
export function classify(reg,ident,resources,schemas){
 const catalogIds=new Set(reg.map(r=>r.store_id)), identityIds=new Set(ident.map(r=>r.store_id));
 const boundSlots=new Set(reg.map(r=>r.slot));
 const candidates=resources.filter(r=>!catalogIds.has(r.storeId)&&!identityIds.has(r.storeId));
 return {
  catalogOnly:reg.filter(r=>!identityIds.has(r.store_id)),
  identityOnly:ident.filter(r=>!catalogIds.has(r.store_id)),
  unboundSchemas:schemas.filter(s=>!boundSlots.has(s)),
  unallocatedFixedSlots:['pro_a','pro_b','enterprise_a','enterprise_b'].filter(s=>!boundSlots.has(s)),
  orphanContainers:candidates,
  registeredResources:resources.filter(r=>catalogIds.has(r.storeId)||identityIds.has(r.storeId)),
 };
}
function snapshot(run=docker){
 for(const service of ['catalog-db','full-shared-db']){
  const name=project+'-'+service+'-1',meta=inspect(run,name),labels=meta?.Config?.Labels??{};
  if(meta?.Name!=='/'+name||labels['com.docker.compose.project']!==project||labels['com.docker.compose.service']!==service)throw Error('Authoritative database ownership mismatch');
 }
 const reg=registry(run);
 const ident=rows(run,shared,'greenplus_full_shared',"SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,status FROM gp_control.stores ORDER BY store_id)t;");
 const schemas=rows(run,shared,'greenplus_full_shared',"SELECT coalesce(json_agg(nspname),'[]') FROM pg_namespace WHERE nspname ~ '^pro_([a-f0-9]{32}|a|b)$';");
 const names=run(['container','ls','-a','--filter','label=com.docker.compose.project='+project,'--format','{{.Names}}']).split(/\r?\n/).filter(Boolean);
 const resources=[];
 for(const name of names){
  const m=/^gp-canonical-(rest|db)-(pro|enterprise)-([a-f0-9]{32})$/.exec(name);
  if(!m||m[1]==='db'&&m[2]!=='enterprise')continue;
  const x=m[3],storeId=[x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-');
  const r={name,kind:m[1],storeId};
  const info=inspect(run,name);
  if(ownedDynamic(info,r))resources.push({...r,running:info.State.Running===true});
 }
 const report=classify(reg,ident,resources,schemas);
 // Report volumes even when their containers were removed. Never delete them.
 const volumes=run(['volume','ls','--filter','label=com.docker.compose.project='+project,'--format','{{.Name}}']).split(/\r?\n/).filter(Boolean);
 const allIds=new Set([...reg,...ident].map(x=>x.store_id.replaceAll('-','')));
 const orphanVolumes=[];
 for(const name of volumes){
  const m=/^gp-canonical-db-enterprise-([a-f0-9]{32})-data$/.exec(name);
  if(m&&!allIds.has(m[1])){const meta=JSON.parse(run(['volume','inspect',name]))[0];const l=meta.Labels??{};if(l['com.docker.compose.project']===project&&l['com.greenplus.canonical-kind']==='volume'&&l['com.greenplus.canonical-tenant']?.replaceAll('-','')===m[1])orphanVolumes.push(name);}
 }
 return {...report,orphanVolumes};
}
function main(){
 const args=process.argv.slice(2);
 const option=args.find(x=>x.startsWith('--quarantine=')||x.startsWith('--disable-unregistered='));
 if(args.length>1||args.length&&!option)throw Error('Usage: node scripts/tenant-runtime-inventory.mjs [--quarantine=STORE_UUID | --disable-unregistered=STORE_UUID]');
 assertLocal();
 const report=snapshot();
 if(!option){console.log(JSON.stringify(report,null,2));return;}
 const store=option.split('=')[1];
 if(!UUID.test(store))throw Error('Invalid store UUID');
 if(option.startsWith('--disable-unregistered=')){
  if(!snapshot().identityOnly.some(r=>r.store_id===store))throw Error('Store is not an unregistered identity profile');
  // Only an unused profile may be disabled; retain every record and foreign key.
  const sql="WITH changed AS (UPDATE gp_control.stores s SET status='inactive' WHERE s.store_id='"+store+"'::uuid AND s.status='active' AND s.manager_id IS NULL AND NOT EXISTS(SELECT 1 FROM gp_control.users u WHERE u.store_id=s.store_id) AND NOT EXISTS(SELECT 1 FROM gp_control.store_members m WHERE m.store_id=s.store_id) RETURNING s.store_id) SELECT coalesce(json_agg(changed),'[]') FROM changed;";
  const changed=rows(docker,shared,'greenplus_full_shared',sql);
  if(changed.length!==1)throw Error('Profile is not active or has assigned users/manager/members; manual review required');
  console.log('[DISABLED] '+store+' (identity profile retained; no records removed)');return;
 }
 // Re-read both authorities and ownership before each stop. No deletes, no volume removal.
 const candidates=report.orphanContainers.filter(r=>r.storeId===store).sort((a,b)=>Number(b.kind==='rest')-Number(a.kind==='rest'));
 if(!candidates.length)throw Error('No verified orphan containers for this store');
 for(const c of candidates){
  const fresh=snapshot().orphanContainers.find(r=>r.name===c.name&&r.storeId===store);
  if(!fresh)throw Error('Registry/ownership changed; stop aborted');
  if(fresh.running)docker(['stop',fresh.name]);
  console.log('[QUARANTINED] '+fresh.name+' (data retained; docker start restores)');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{main();}catch(e){console.error('[BLOCKED] Inventory unavailable; ensure owned Catalog and identity databases are running. '+e.message);process.exitCode=1;}}
