import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {STAFF_SURFACES,staffSurface,staffRoleAllowed,staffRequestHeaders} from '../packages/supabase-shared/src/staff-surface.mjs';
import {canAccessApi,canAccessPage} from '../web-admin/src/lib/portal-access.ts';
import {workspaceTasks} from '../scripts/dev-workspace.mjs';
import {computePortalSourceFingerprints} from '../scripts/dev-prewarm.mjs';
test('staff roles and cookie names are isolated between portals',()=>{
 assert.equal(staffSurface('manager'),'manager');assert.equal(staffSurface('invalid'),'admin');
 for(const role of ['admin','manager','employee','customer','shipper',null]){
  assert.equal(staffRoleAllowed('admin',role),role==='admin');
  assert.equal(staffRoleAllowed('manager',role),['manager','employee'].includes(role));
 }
 assert.notEqual(STAFF_SURFACES.admin.cookie,STAFF_SURFACES.manager.cookie);
 const source=new Headers({cookie:'gp_admin_auth=admin; gp_current_store=A; gp_manager_auth=manager; gp_manager_current_store=B; other=x'});
 const forwarded=staffRequestHeaders(source,'manager');
 assert.equal(forwarded.get('cookie'),'gp_manager_auth=manager; gp_manager_current_store=B; other=x');
 assert.equal(staffRequestHeaders(new Headers({cookie:'gp_admin_auth=admin'}),'manager').get('cookie'),null);
 assert.equal(staffRequestHeaders(source,'admin').get('cookie'),source.get('cookie'));
});
test('manager and employee permissions cover operational settings and reject platform access',()=>{
 assert.equal(canAccessPage('manager','/settings/shipping'),true);
 assert.equal(canAccessApi('manager','/api/settings/shipping','PUT'),true);
 assert.equal(canAccessApi('employee','/api/settings/shipping','PUT'),false);
 assert.equal(canAccessApi('employee','/api/settings/shipping','GET'),true);
 for(const path of ['/api/platform/dashboard','/api/tenant-demo','/api/settings/storage-mode','/api/ai/docker-preview','/api/ai/cron'])
  assert.equal(canAccessApi('manager',path,'GET'),false,path);
 assert.equal(canAccessApi('manager','/api/location','GET'),true);
 assert.equal(canAccessApi('employee','/api/users/me','GET'),true);
});
test('four workspaces and shared route wrappers resolve to source files',()=>{
 assert.deepEqual(workspaceTasks().slice(0,4).map(({name,port})=>[name,port]),[
  ['web-admin',3000],['web-manager',3001],['web-shipper',3002],['web-client',3003]]);
 function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(dir,e.name)):[resolve(dir,e.name)]);}
 let count=0;
 for(const file of walk(resolve('web-manager/src/app'))){
  if(!/\.(tsx|ts)$/.test(file))continue;
  const contents=readFileSync(file,'utf8');if(!contents.startsWith('// Shared staff implementation'))continue;
  const target=contents.match(/from "([^"]+)"/)?.[1];assert.ok(target,file);
  assert.ok(['.ts','.tsx'].some(ext=>existsSync(resolve(dirname(file),target)+ext)),file);count++;
 }
 assert.ok(count>90);
});

test('manager global error declares the Next.js client boundary',()=>{
 const source=readFileSync('web-manager/src/app/global-error.tsx','utf8');
 assert.match(source,/^["']use client["'];/);
});
