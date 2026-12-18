import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkedLocalStatus,localWebEnv,localRequested,localContainerNames} from '../scripts/local-core.mjs';
import {webOnlyEnv} from '../scripts/web-mode.mjs';
import {canUseClientPortal} from '../packages/supabase-shared/src/client-portal-policy.mjs';
import {shipperPortalRole} from '../web-shipper/src/lib/shipper-shared-auth.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('local backend never accepts remote, path, credentials or mismatched port',()=>{
 const raw={ANON_KEY:'anon',SERVICE_ROLE_KEY:'service'};for(const API_URL of ['https://cloud.supabase.co','http://192.168.1.2:54321','http://127.0.0.1:54322','http://localhost:54321/other','http://x@localhost:54321','http://localhost:54321/?a=b'])assert.throws(()=>checkedLocalStatus({...raw,API_URL}));
 assert.deepEqual(checkedLocalStatus({...raw,API_URL:'http://localhost:54321'}),{url:'http://127.0.0.1:54321',anon:'anon',service:'service'});
 assert.throws(()=>checkedLocalStatus({API_URL:'http://localhost:54321'}));
});
test('local process env overrides both database URL aliases, all keys and HMAC; web-only does not activate local mode',()=>{
 const cloud={NEXT_PUBLIC_SUPABASE_URL:'https://cloud.supabase.co',SUPABASE_URL:'https://cloud.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'cloud-anon',SUPABASE_SERVICE_ROLE_KEY:'cloud-secret',AUTH_HANDOFF_SECRET:'cloud-session',GREENPLUS_DOCKER:'true'};
 const env=localWebEnv(cloud,{url:'http://127.0.0.1:54321',anon:'local-anon',service:'local-service',session:'local-session',mfa:'local-mfa'});
 assert.equal(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_URL);assert.equal(env.SUPABASE_URL,'http://127.0.0.1:54321');assert.equal(env.SUPABASE_SERVICE_ROLE_KEY,'local-service');assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'local-anon');assert.equal(env.AUTH_HANDOFF_SECRET,'local-session');assert.equal(env.AUTH_SESSION_SECRET,'local-session');assert.equal(env.GREENPLUS_MFA_ENCRYPTION_KEY,'local-mfa');assert.equal(env.GREENPLUS_DOCKER_REMOTE_ENABLED,'false');assert.equal(cloud.SUPABASE_SERVICE_ROLE_KEY,'cloud-secret');assert.throws(()=>webOnlyEnv(cloud),/Supabase Online data access is disabled/);assert.equal(localRequested({}),false);assert.equal(localRequested(cloud),false);
 assert.throws(()=>localWebEnv(cloud,{url:'https://cloud.supabase.co',anon:'x',service:'x',session:'x',mfa:'x'}));
});
test('fast start only selects known containers from exact local project',()=>{
 assert.deepEqual(localContainerNames(['supabase_db_GreenPlus','supabase_rest_GreenPlus','supabase_db_other','supabase_evil_GreenPlus','other'], 'GreenPlus'),['supabase_db_GreenPlus','supabase_rest_GreenPlus']);
});
test('requested matrix: admin all three, manager Admin and Client, employee Admin, shipper Shipper, customer Client',async()=>{
 const {asPortalRole}=await import('../web-admin/src/lib/portal-access.ts');for(const [role,admin,shipper,client] of [['admin',true,true,true],['manager',true,false,true],['employee',true,false,false],['shipper',false,true,false],['customer',false,false,true],['unknown',false,false,false]]){assert.equal(!!asPortalRole(role),admin,role);assert.equal(!!shipperPortalRole({role_name:role,is_admin:role==='admin',is_shipper:role==='shipper'}),shipper,role);assert.equal(canUseClientPortal(role),client,role);}
 for(const p of ['web-client/backend/core/request-auth.ts','web-client/backend/core/require-customer-page.ts','web-client/backend/modules/customer-auth/facades/auth.facade.ts','web-client/src/app/api/auth/customer-session/route.ts']) assert.match(read(p),/canUseClientPortal\(/);
 assert.match(read('web-client/backend/core/request-auth.ts'),/sessionIsActive\(supabaseServer,token,identity.userId,"client"\)/);
});
test('seed uses local-only Docker psql and preserves pre-existing account; startup does not seed',()=>{const src=read('scripts/local-core.mjs');assert.match(src,/assertLocalDocker\(\)/);assert.match(src,/docker\(\['exec','-i',dbName,'psql'/);assert.match(src,/hashPassword\('password'\)/);assert.match(src,/IF EXISTS \(SELECT 1 FROM public.users WHERE lower\(email\)='admin@email.com'\)/);assert.doesNotMatch(src,/db push|--linked|db reset/);assert.doesNotMatch(src.split('export async function readLocalCore')[1].split('if(process.argv')[0],/seedLocalAdmin\(|cli\(/);});
