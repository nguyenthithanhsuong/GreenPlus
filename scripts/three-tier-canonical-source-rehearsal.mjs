/** Restore the exact Online public snapshot into an ephemeral, disconnected PG17.
 * Never import into live tenant/control-plane schemas. All data writes rolled back.
 */
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,lstatSync} from 'node:fs';
import {resolve,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonicalTableNames,dynamicMigrationPlan} from './three-tier-full-schema.mjs';
import {dynamicMigrationSql} from './three-tier-canonical-dynamic.mjs';
import {inspectSnapshot} from './three-tier-canonical-source-export.mjs';
const root=resolve(import.meta.dirname,'..');
const quote=x=>'"'+x.replaceAll('"','""')+'"';
const tables=canonicalTableNames.map(t=>'public.'+quote(t)).join(',');
const literal=x=>"'"+x.replaceAll("'","''")+"'";
const array=canonicalTableNames.map(literal).join(',');
const sha=b=>createHash('sha256').update(b).digest('hex');
export const MAX_BYTES=64*1024*1024;
export function buildRehearsalSql(raw){if(!Buffer.isBuffer(raw)||raw.length>MAX_BYTES)throw Error('Rehearsal snapshot exceeds bounded input');const lines=raw.toString('utf8').split(/\r?\n/).filter(x=>x.trim());const encoded=[];for(const line of lines){const rec=JSON.parse(line);if(rec.kind==='row'){if(!canonicalTableNames.includes(rec.table))throw Error('Unknown snapshot table');encoded.push(Buffer.from(line,'utf8').toString('base64'));}}return `BEGIN;
SET LOCAL search_path=pg_catalog,pg_temp;
SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL extra_float_digits=3;
CREATE TEMP TABLE gp_encoded(line text NOT NULL) ON COMMIT DROP;
COPY gp_encoded(line) FROM STDIN;
${encoded.length?encoded.join('\n')+'\n':''}\\.
CREATE TEMP TABLE gp_rows(t text NOT NULL,r jsonb NOT NULL) ON COMMIT DROP;
INSERT INTO gp_rows SELECT x->>'table',x->'row' FROM (SELECT convert_from(decode(line,'base64'),'UTF8')::jsonb x FROM gp_encoded) s;
CREATE INDEX ON gp_rows(t);
DO $guard$ DECLARE tab text; c record; expected text[]; BEGIN
 FOR tab IN SELECT unnest(ARRAY[${array}]) LOOP
   IF to_regclass(format('public.%I',tab)) IS NULL THEN RAISE EXCEPTION 'Missing table %',tab; END IF;
   SELECT array_agg(a.attname::text ORDER BY a.attname::text) INTO expected FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',tab)) AND a.attnum>0 AND NOT a.attisdropped;
   IF EXISTS (SELECT 1 FROM gp_rows WHERE gp_rows.t=tab AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(r) k) IS DISTINCT FROM expected) THEN RAISE EXCEPTION 'Snapshot column drift %',tab; END IF;
 END LOOP;
 FOR c IN SELECT conrelid::regclass rel,conname FROM pg_constraint WHERE contype='f' AND conrelid IN (SELECT to_regclass(format('public.%I',x)) FROM unnest(ARRAY[${array}]) x) LOOP
   EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE INITIALLY DEFERRED',c.rel,c.conname);
 END LOOP;
END $guard$;
TRUNCATE ${tables};
SET CONSTRAINTS ALL DEFERRED;
DO $restore$ DECLARE tab text; cols text; vals text; BEGIN
 FOR tab IN SELECT unnest(ARRAY[${array}]) LOOP
  EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER',tab);
  SELECT string_agg(format('%I',attname),',' ORDER BY attnum),string_agg(format('v.%I',attname),',' ORDER BY attnum) INTO cols,vals FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',tab)) AND attnum>0 AND NOT attisdropped AND attgenerated='';
  EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM gp_rows s CROSS JOIN LATERAL jsonb_populate_record(NULL::public.%I,s.r) v WHERE s.t=$1',tab,cols,vals,tab) USING tab;
 END LOOP;
END $restore$;
SET CONSTRAINTS ALL IMMEDIATE;
DO $verify$ DECLARE tab text; mismatch boolean; BEGIN
 FOR tab IN SELECT unnest(ARRAY[${array}]) LOOP
  EXECUTE format('SELECT EXISTS ((SELECT to_jsonb(x) FROM public.%I x EXCEPT ALL SELECT r FROM gp_rows WHERE t=$1) UNION ALL (SELECT r FROM gp_rows WHERE t=$1 EXCEPT ALL SELECT to_jsonb(x) FROM public.%I x))',tab,tab) INTO mismatch USING tab;
  IF mismatch THEN RAISE EXCEPTION 'Row content mismatch %',tab; END IF;
 END LOOP;
END $verify$;
SELECT 'PASS snapshot row multiset and deferred foreign keys';
ROLLBACK;
`;}
function run(args,{input,env=process.env,timeout=300000}={}){const r=spawnSync('docker',args,{cwd:root,input,env,timeout,encoding:'utf8',maxBuffer:4*1024*1024,windowsHide:true});if(r.error||r.status!==0)throw Error(`Docker ${args[0]} failed (${r.error?.code??r.status}); sensitive SQL output suppressed`);return r.stdout.trim();}
async function verified(dir){const file=resolve(dir,'public-rows.jsonl'),manifest=resolve(dir,'manifest.json');for(const p of [file,manifest]){const st=lstatSync(p);if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_BYTES)throw Error('Invalid or oversized snapshot file');}const m=JSON.parse(readFileSync(manifest,'utf8'));const inventory=await inspectSnapshot(file);if(m.complete!==true||JSON.stringify(m.inventory)!==JSON.stringify(inventory))throw Error('Snapshot manifest mismatch');const raw=readFileSync(file);if(sha(raw)!==inventory.sha256)throw Error('Snapshot changed during verification');return raw;}
async function main(){const [action='plan',...args]=process.argv.slice(2);if(action==='plan'&&!args.length){console.log(JSON.stringify({source:'verified 58-table public snapshot',target:'disconnected ephemeral postgres:17-alpine',checks:['exact column set','constraints','foreign keys','exact row multiset'],maxBytes:MAX_BYTES,rollback:'always; scratch removed',liveImport:false,tenantProjection:false},null,2));return;}const dir=args.find(a=>a.startsWith('--dir='))?.slice(6);if(action!=='run'||!dir||!isAbsolute(dir)||args.length!==3||!args.includes('--apply')||!args.includes('--sensitive')||process.env.CI==='true'||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('Use plan or run --dir=<absolute protected snapshot> --apply --sensitive on local dev');const host=process.env.DOCKER_HOST||run(['context','inspect','--format','{{.Endpoints.docker.Host}}']);if(!/^(unix:\/\/|npipe:\/\/)/.test(host))throw Error('Local Docker required');const raw=await verified(dir),sql=buildRehearsalSql(raw),name='gp-source-drill-'+randomBytes(12).toString('hex');const env={...process.env,POSTGRES_PASSWORD:randomBytes(32).toString('hex')};run(['run','-d','--pull=never','--name',name,'--label','com.greenplus.source-drill=true','--network','none','--tmpfs','/var/lib/postgresql/data:rw,size=4g','--env','POSTGRES_PASSWORD','--env','POSTGRES_DB=greenplus_drill','postgres:17-alpine'],{env});const psql=input=>run(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','greenplus_drill'],{input});try{for(let i=0;;i++){try{psql('SELECT 1;');break;}catch(e){if(i>=60)throw e;await new Promise(r=>setTimeout(r,1000));}}psql(readFileSync(resolve(root,'docker/three-tier/full-schema/bootstrap.sql'),'utf8'));psql('CREATE PUBLICATION supabase_realtime;');psql(dynamicMigrationSql({schema:'public'},dynamicMigrationPlan('public')));const output=psql(sql);if(!output.includes('PASS snapshot row multiset and deferred foreign keys'))throw Error('Rehearsal verification missing');console.log('PASS isolated public snapshot rehearsal. Transaction rolled back; no tenant projection or application cutover certified.');}finally{const info=JSON.parse(run(['container','inspect',name]))[0];if(info.Config.Labels?.['com.greenplus.source-drill']==='true')run(['rm','-f',name]);}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('BLOCKED:',e.message);process.exitCode=1;});
