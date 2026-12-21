import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectDependencyCache,syncDependencyCache,DEPENDENCY_MANIFEST_REL,hasCompilerCache} from '../scripts/dev-cache.mjs';
import {planPortalPrewarm} from '../scripts/dev-prewarm.mjs';

test('unrecorded dependencies are unverified; explicit update records actual installed lock; drift invalidates',()=>{
 const root=mkdtempSync(join(tmpdir(),'gp-deps-'));
 try {
   for(const portal of ['web-admin','web-manager','web-shipper','web-client']){
     mkdirSync(join(root,portal),{recursive:true});
     writeFileSync(join(root,portal,'package.json'),'{}');
   }
   mkdirSync(join(root,'node_modules/next/dist/bin'),{recursive:true});
   writeFileSync(join(root,'node_modules/next/dist/bin/next'),'next');
   writeFileSync(join(root,'package-lock.json'),'{}');
   writeFileSync(join(root,'node_modules/.package-lock.json'),'{"packages":{}}');
   const options={npmVersion:'10.5.0'};
   assert.equal(inspectDependencyCache(root,options).status,'UNVERIFIED');
   assert.equal(existsSync(join(root,DEPENDENCY_MANIFEST_REL)),false);
   let installs=0;
   const runCommand=()=>{installs++;return {status:0};};
   assert.equal(syncDependencyCache(root,{...options,runCommand}).status,'HIT');
   assert.equal(syncDependencyCache(root,{...options,runCommand}).action,'reused');
   assert.equal(installs,1);
   writeFileSync(join(root,'node_modules/.package-lock.json'),'{"changed":true}');
   assert.equal(inspectDependencyCache(root,options).status,'DRIFTED');
   rmSync(join(root,'node_modules/next/dist/bin/next'));
   assert.throws(()=>syncDependencyCache(root,{...options,runCommand}),/complete dependency cache/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('a blank cache and auth redirects are never eligible for a compilation hit',()=>{
 const root=mkdtempSync(join(tmpdir(),'gp-cache-'));
 try{
   mkdirSync(join(root,'nested'),{recursive:true});
   assert.equal(hasCompilerCache(root),false);
   writeFileSync(join(root,'nested/db'),'compiler bytes');
   assert.equal(hasCompilerCache(root),true);
 }finally{rmSync(root,{recursive:true,force:true});}
 const current={sourceFingerprint:'s',portalSharedFingerprint:'shared',runtimeVersion:'v',routeFingerprints:{'/':'a','/dashboard':'b'}};
 const previous={...current,mode:'core',routes:['/','/dashboard'],warmedRoutes:['/'],deferredRoutes:['/dashboard']};
 assert.deepEqual(planPortalPrewarm({portal:{directory:'web-admin'},routes:['/','/dashboard'],currentFingerprints:current,previousEntry:previous}).routesToWarm,['/dashboard']);
});
