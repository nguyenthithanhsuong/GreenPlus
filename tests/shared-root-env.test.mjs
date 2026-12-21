import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { readAssignments, planUnification, applyUnification } from '../scripts/unify-web-env.mjs';

const root = resolve(import.meta.dirname, '..');
const fixture = () => {
  const path = mkdtempSync(resolve(tmpdir(), 'greenplus-root-env-'));
  for (const app of ['web-admin', 'web-manager', 'web-client', 'web-shipper']) mkdirSync(resolve(path, app));
  return path;
};

test('all four Next apps use the same root reader, no workspace dotenv override', () => {
  for (const app of ['web-admin','web-manager','web-client','web-shipper']) {
    const config=readFileSync(resolve(root,app,'next.config.ts'),'utf8');
    assert.match(config,/readRootEnv\(resolve\(process\.cwd\(\), "\.\."\)\)/);
    assert.doesNotMatch(config,/\.env\.local|override:\s*true/);
  }
});
test('Docker gateway connector writes only root .env', () => {
  const script=readFileSync(resolve(root,'scripts/three-tier-connect-admin.mjs'),'utf8');
  assert.match(script,/ADMIN_ENV_PATH = '\.env'/);
  assert.doesNotMatch(script,/ADMIN_ENV_PATH = 'web-admin\//);
});
test('planning is read only and applying merges distinct keys, backing up old files', () => {
  const dir = fixture();
  try {
    writeFileSync(resolve(dir, '.env.local'), 'GREENPLUS_AI_SERVICE_URL=http://127.0.0.1:8100\n');
    writeFileSync(resolve(dir, 'web-admin/.env.local'), 'AUTH_HANDOFF_SECRET=secret\n');
    writeFileSync(resolve(dir, 'web-client/.env.local'), 'NEXT_PUBLIC_SAMPLE=test\n');
    writeFileSync(resolve(dir, 'web-shipper/.env.local'), 'AUTH_HANDOFF_SECRET=secret\n');
    const plan = planUnification(dir);
    assert.equal(plan.sources.length, 4);
    assert.equal(plan.added.length, 3);
    assert.deepEqual(plan.conflicts, []);
    assert.equal(existsSync(resolve(dir, 'web-admin/.env.local')), true);
    assert.deepEqual(applyUnification(dir), { moved: 4, added: 3 });
    const merged = readFileSync(resolve(dir, '.env'), 'utf8');
    assert.equal(existsSync(resolve(dir,'.env.local')), false);
    assert.equal(existsSync(resolve(dir,'.env.local.greenplus-migrated.bak')), true);
    assert.equal(readAssignments(merged, '.env.local').get('AUTH_HANDOFF_SECRET').value, 'secret');
    assert.equal(readAssignments(merged, '.env.local').get('NEXT_PUBLIC_SAMPLE').value, 'test');
    for (const app of ['web-admin', 'web-client', 'web-shipper']) {
      assert.equal(existsSync(resolve(dir, `${app}/.env.local`)), false);
      assert.equal(existsSync(resolve(dir, `${app}/.env.local.greenplus-migrated.bak`)), true);
    }
    assert.deepEqual(applyUnification(dir), { moved: 0, added: 0 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('conflicting key values across apps or root are blocked without changing files', () => {
  const dir = fixture();
  try {
    writeFileSync(resolve(dir, '.env.local'), 'AUTH_HANDOFF_SECRET=one\n');
    writeFileSync(resolve(dir, 'web-admin/.env.local'), 'AUTH_HANDOFF_SECRET=two\n');
    const plan = planUnification(dir);
    assert.deepEqual(plan.conflicts, ['AUTH_HANDOFF_SECRET']);
    assert.throws(() => applyUnification(dir), /Conflicting key names/);
    assert.equal(readFileSync(resolve(dir, '.env.local'), 'utf8'), 'AUTH_HANDOFF_SECRET=one\n');
    assert.equal(existsSync(resolve(dir, 'web-admin/.env.local')), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('unsupported syntax or backup collisions fail safely', () => {
  const dir = fixture();
  try {
    writeFileSync(resolve(dir, 'web-admin/.env.local'), 'BAD_MALFORMED_LINE\n');
    assert.throws(() => planUnification(dir), /Unsupported dotenv syntax/);
    writeFileSync(resolve(dir, 'web-admin/.env.local'), 'AUTH_HANDOFF_SECRET=one\n');
    writeFileSync(resolve(dir, 'web-admin/.env.local.greenplus-migrated.bak'), 'old-backup');
    assert.throws(() => applyUnification(dir), /Backup already exists/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('root .env and legacy file merge preserves private config, removes identical duplicates and public token aliases',async()=>{
  const {readRootEnv}=await import('../scripts/lib/root-env.mjs');
  const dir=fixture();
  try{
    const before='﻿# comment\r\nAUTH_HANDOFF_SECRET=synthetic\r\nAUTH_HANDOFF_SECRET=synthetic\r\nSENTRY_AUTH_TOKEN=token\r\nNEXT_PUBLIC_SENTRY_AUTH_TOKEN=token\r\n';
    writeFileSync(resolve(dir,'.env'),before);
    writeFileSync(resolve(dir,'.env.local'),'GREENPLUS_DOCKER=false\nNEXT_PUBLIC_BETTER_STACK_SOURCE_TOKEN=mock-token\n');
    writeFileSync(resolve(dir,'web-manager/.env'),'NEXT_PUBLIC_WEB_MANAGER_URL=http://localhost:3001\n');
    assert.throws(()=>readRootEnv(dir,{}),/Legacy env files/);
    assert.deepEqual(planUnification(dir).conflicts,[]);
    applyUnification(dir);
    const result=readRootEnv(dir,{GREENPLUS_DOCKER:'true'});
    assert.equal(result.GREENPLUS_DOCKER,'true');
    assert.equal(readRootEnv(dir,{}).GREENPLUS_DOCKER,'false');
    assert.equal(result.SENTRY_AUTH_TOKEN,'token');
    assert.equal(result.BETTER_STACK_SOURCE_TOKEN,'mock-token');
    assert.equal(result.NEXT_PUBLIC_SENTRY_AUTH_TOKEN,undefined);
    assert.equal(result.NEXT_PUBLIC_BETTER_STACK_SOURCE_TOKEN,undefined);
    assert.equal((readFileSync(resolve(dir,'.env'),'utf8').match(/^AUTH_HANDOFF_SECRET=/gm)||[]).length,1);
    assert.equal(readFileSync(resolve(dir,'.env.greenplus-migrated.bak'),'utf8'),before);
    assert.throws(()=>readRootEnv(dir,{NEXT_PUBLIC_SENTRY_AUTH_TOKEN:'unsafe'}),/Public secret aliases prohibited/);
    assert.deepEqual(applyUnification(dir),{moved:0,added:0});
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('conflicting root values and conflicting secret aliases fail without moving original files',()=>{
  const dir=fixture();
  try{
    writeFileSync(resolve(dir,'.env'),'AUTH_HANDOFF_SECRET=one\nSENTRY_AUTH_TOKEN=one\n');
    writeFileSync(resolve(dir,'.env.local'),'AUTH_HANDOFF_SECRET=two\nNEXT_PUBLIC_SENTRY_AUTH_TOKEN=two\n');
    assert.deepEqual(planUnification(dir).conflicts,['AUTH_HANDOFF_SECRET','SENTRY_AUTH_TOKEN']);
    assert.throws(()=>applyUnification(dir),/Conflicting key names/);
    assert.equal(existsSync(resolve(dir,'.env.local')),true);
    assert.equal(existsSync(resolve(dir,'.env.greenplus-migrated.bak')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('mode-specific files require explicit consolidation, no globalizing mode-specific secrets',()=>{
  const dir=fixture();
  try{
    writeFileSync(resolve(dir,'web-manager/.env.production'),'DATABASE_URL=mock\n');
    assert.throws(()=>planUnification(dir),/Mode-specific env found/);
    assert.equal(existsSync(resolve(dir,'web-manager/.env.production')),true);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('AI and web Compose consume root env and only forward explicit runtime keys',()=>{
 const compose=readFileSync(resolve(root,'docker-compose.yml'),'utf8');
 const ops=readFileSync(resolve(root,'scripts/docker-ops.mjs'),'utf8');
 assert.match(ops,/--env-file','\.env'/);
 assert.match(ops,/readRootEnv\(root\)/);
 assert.doesNotMatch(compose,/env_file:/);
 for(const app of ['web-admin','web-manager','web-client','web-shipper']){
  const part=compose.split('  '+app+':\n')[1].split(/\n  (?:web-|nginx:)/)[0];
  assert.match(part,/AI_LLM_KEY: \$\{AI_LLM_KEY:-\}/);
  assert.match(part,/GREENPLUS_GEOCODER_ORIGIN:/);
  assert.match(part,/RESEND_API_KEY:/);
  assert.doesNotMatch(part,/SENTRY_AUTH_TOKEN:|VERCEL_TOKEN:/);
  if(app!=='web-admin')assert.match(part,/GOOGLE_OAUTH_CLIENT_SECRET:/);
  else assert.match(part,/GREENPLUS_AI_CRON_SECRET:/);
 }
});
