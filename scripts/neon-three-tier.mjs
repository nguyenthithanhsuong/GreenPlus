// Provisions only dedicated empty Neon demo endpoints. Never prints connection URIs.
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=resolve(import.meta.dirname,'..');
const slots=[['shared','SHARED'],['enterprise-a','ENTERPRISE_A'],['enterprise-b','ENTERPRISE_B']];
export function neonUri(raw,rest=false){
 let u;try{u=new URL(raw);}catch{throw Error('Missing/invalid Neon URI');}
 if(!['postgres:','postgresql:'].includes(u.protocol)||!u.hostname.endsWith('.neon.tech')||!u.username||!u.password||!/^\/[A-Za-z0-9_-]+$/.test(u.pathname)||u.port&&u.port!=='5432'||u.hash)throw Error('Dedicated Neon PostgreSQL URI required');
 if(u.searchParams.get('sslmode')!=='verify-full')throw Error('TLS sslmode=verify-full required');
 if(rest&&decodeURIComponent(u.username)!=='greenplus_postgrest')throw Error('REST must use least privilege role greenplus_postgrest');
 if(!rest&&u.hostname.includes('-pooler.'))throw Error('Use direct Neon endpoint for provisioning');
 return u;
}
function identity(u){return u.hostname.replace('-pooler.','.')+u.pathname;}
export function configuration(env=process.env){const rows=slots.map(([dir,slot])=>{const admin=neonUri(env[`NEON_${slot}_ADMIN_URL`]),rest=neonUri(env[`NEON_${slot}_REST_URL`],true);if(identity(admin)!==identity(rest)||admin.username===rest.username)throw Error('REST and admin must address same database with distinct roles');return {dir,slot,admin,rest};});if(new Set(rows.map(r=>r.admin.hostname)).size!==3)throw Error('Use three distinct dedicated Neon endpoints');return rows;}
function files(dir){return readdirSync(resolve(root,'docker/three-tier/sql',dir)).filter(n=>/^\d+.*\.sql$/.test(n)).sort().map(name=>({name,sql:readFileSync(resolve(root,'docker/three-tier/sql',dir,name),'utf8')}));}
function run(row,sql){const u=row.admin;const env={...process.env,PGHOST:u.hostname,PGPORT:u.port||'5432',PGDATABASE:decodeURIComponent(u.pathname.slice(1)),PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGSSLMODE:'verify-full',PGSSLROOTCERT:u.searchParams.get('sslrootcert')||'system',PGCONNECT_TIMEOUT:'10',NEON_REST_PASSWORD:decodeURIComponent(row.rest.password)};delete env.PGSERVICE;delete env.PGOPTIONS;const p=spawnSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-f','-'],{input:sql,encoding:'utf8',env,timeout:120000});if(p.status!==0)throw Error(`${row.slot}: psql failed; inspect dedicated database locally, do not retry blindly`);return p.stdout.trim();}
function fingerprint(list){return createHash('sha256').update(list.map(x=>x.name+'\n'+x.sql).join('\n')).digest('hex');}
function main(){const cmd=process.argv[2]||'--plan';if(!['--plan','--apply','--check'].includes(cmd))throw Error('Use --plan, --apply or --check');if(cmd==='--plan'){for(const [dir,slot] of slots)console.log(slot,files(dir).map(f=>f.name).join(', '));return;}if(cmd==='--apply'&&process.env.GREENPLUS_NEON_ALLOW_PROVISION!=='true')throw Error('Explicit provisioning permission required');const rows=configuration();for(const row of rows){const list=files(row.dir),hash=fingerprint(list);const state=run(row,"SELECT CASE WHEN to_regclass('public.gp_neon_lab_manifest') IS NOT NULL THEN 'managed' WHEN EXISTS (SELECT 1 FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_%') OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('web_anon','greenplus_postgrest')) THEN 'nonempty' ELSE 'empty' END;");if(state==='managed'){if(run(row,'SELECT fingerprint FROM public.gp_neon_lab_manifest;')!==hash)throw Error(row.slot+': schema fingerprint differs; manual upgrade required');console.log(row.slot+': manifest matches');continue;}if(cmd==='--check'||state!=='empty')throw Error(row.slot+': unmanaged or nonempty database; no changes made to this slot');
 // Existing SQL contains explicit transaction boundaries. A failed partial install is never auto-retried.
 const auth="\\getenv rest_password NEON_REST_PASSWORD\nCREATE ROLE greenplus_postgrest LOGIN NOINHERIT;\nSELECT format('ALTER ROLE greenplus_postgrest PASSWORD %L', :'rest_password')\\gexec\nGRANT web_anon TO greenplus_postgrest;\n";
 run(row,list.map(x=>x.sql).join('\n')+'\n'+auth+`\nCREATE TABLE public.gp_neon_lab_manifest(fingerprint text NOT NULL);\nINSERT INTO public.gp_neon_lab_manifest VALUES ('${hash}');\nREVOKE ALL ON public.gp_neon_lab_manifest FROM PUBLIC,web_anon;\n`);console.log(row.slot+': provisioned');}}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
