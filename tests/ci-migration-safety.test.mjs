import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { classifySQL, inventoryMigrations, verifyImmutableBaseline, parseMigrationList, inspectRemoteMigrations, planRemoteMigrations } from '../scripts/ci/migration-safety.mjs';
const root=resolve(import.meta.dirname,'..');
const rows=inventoryMigrations();
const fakeList = (appliedCount) => `LOCAL         | REMOTE        | TIME (UTC)\n${rows.map((r,i)=>`${r.version} | ${i<appliedCount?r.version:''} | unknown`).join('\n')}`;

test('baseline source 0001-0021 is immutable by manifest, not by filenames alone',()=>{
 assert.equal(rows.length,34);
 assert.equal(verifyImmutableBaseline(rows),true);
 assert.throws(()=>verifyImmutableBaseline([{...rows[0],sha256:'f'.repeat(64)},...rows.slice(1)]),/Historical migration edited/);
 assert.throws(()=>verifyImmutableBaseline(rows.slice(1)),/Removed baseline/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(25)),/manual deployment/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(26)),/manual deployment/);
});
test('history parser accepts CLI ASCII and unicode delimiters',()=>{
 assert.deepEqual(parseMigrationList('LOCAL │ REMOTE │ UTC\n0001 │ 0001 │ date\n0002 │      │ date').map(x=>x.remote),['0001',null]);
 assert.deepEqual(parseMigrationList('LOCAL | REMOTE | UTC\n0001 | 0001 | date'),[{local:'0001',remote:'0001'}]);
 assert.deepEqual(parseMigrationList('Local | Remote | Time (UTC)\n `0001` | `0001` | `0001`\n `0002` |       | `0002`'),[
   {local:'0001',remote:'0001'}, {local:'0002',remote:null},
 ]);
 assert.deepEqual(parseMigrationList('Local │ Remote │ Time (UTC)\n `0001` │ `0001` │ `0001`'),[
   {local:'0001',remote:'0001'},
 ]);
 assert.throws(()=>parseMigrationList('Successfully deployed 0019'),/Unable to parse/);
 assert.throws(()=>parseMigrationList('Local | Remote | Time (UTC)\n `0001 | `0001` | `0001`'),/Unrecognized local/);
});
test('Supabase CLI v3 Markdown migration table verifies 34/34 without weakening mismatch checks',()=>{
 const cliOutput = `Target: project greenplus (production)\nWARN: auth config deprecated\nInitialising login role...\n\n   Local  | Remote | Time (UTC)\n  --------|--------|------------\n${rows.map(r => `   \`${r.version}\` | \`${r.version}\` | \`${r.version}\``).join('\n')}`;
 assert.deepEqual(planRemoteMigrations(rows,cliOutput), {applied:34,pending:[]});
 const altered = cliOutput.replace('`0025` | `0025`', '`0025` | `9999`');
 assert.throws(()=>planRemoteMigrations(rows,altered), /diverges/);
 const brokenPrefix = cliOutput.replace('`0030` | `0030`', '`0030` |        ');
 assert.throws(()=>planRemoteMigrations(rows,brokenPrefix), /diverges/);
 const truncated = cliOutput.replace('`0034` | `0034`', '`0034` |        ');
 assert.throws(()=>planRemoteMigrations(rows,truncated), /manual deployment/);
});

test('no remote history, divergent history, and missing old revisions are blocked',()=>{
 assert.throws(()=>planRemoteMigrations(rows,fakeList(0)),/No remote baseline/);
 assert.throws(()=>planRemoteMigrations(rows,`LOCAL | REMOTE | UTC\n0001 | 0099 | date`),/diverges/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(18)),/manual deployment/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(19)),/manual deployment/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(21)),/manual deployment/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(29)),/manual deployment: 0030_live_delivery_fixes/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(30)),/manual deployment: 0031_dispatch_location_consent/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(31)),/manual deployment: 0032_atomic_delivery_assignment/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(32)),/manual deployment: 0033_atomic_ai_promotion_approval/);
 assert.throws(()=>planRemoteMigrations(rows,fakeList(33)),/manual deployment: 0034_durable_ai_maintenance/);
 assert.deepEqual(planRemoteMigrations(rows,fakeList(34)),{applied:34,pending:[]});
});
test('auto-safe migrations allow only explicitly labeled nullable additive columns',()=>{
 const good='-- greenplus:autodeploy-safe\nBEGIN;\nALTER TABLE public.products ADD COLUMN IF NOT EXISTS extra_note text NULL;\nCOMMIT;';
 assert.equal(classifySQL(good).autoSafe,true);
 assert.equal(classifySQL(good.replace('-- greenplus:autodeploy-safe','-- any text')).autoSafe,false);
 assert.equal(classifySQL(good.replace(' text NULL',' text NOT NULL')).autoSafe,false);
 assert.equal(classifySQL(good.replace(' text NULL',' text DEFAULT now()')).autoSafe,false);
 assert.equal(classifySQL(good+'\nDROP TABLE public.products;').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nDO $$BEGIN EXECUTE \'DROP TABLE users\'; END$$;').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nALTER TABLE public.products DISABLE ROW LEVEL SECURITY;').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nGRANT ALL ON public.users TO anon;').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nUPDATE public.users SET status=\'active\';').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nALTER TABLE public.products ADD COLUMN IF NOT EXISTS label text; -- DROP TABLE x').autoSafe,true);
});
test('SQL body quoted semicolons cannot masquerade as safe DDL',()=>{
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nALTER TABLE public.products ADD COLUMN IF NOT EXISTS x text;\nSELECT \';DROP TABLE users;\';').autoSafe,false);
 assert.equal(classifySQL('-- greenplus:autodeploy-safe\nALTER TABLE public.products ADD COLUMN IF NOT EXISTS x text; /* unterminated').autoSafe,false);
});
test('migration CI is gated after verified main, with no independent push deploy',()=>{
 const yaml=readFileSync(resolve(root,'.github/workflows/supabase-migrations-auto.yml'),'utf8');
 for(const s of ['workflow_run:','conclusion == \'success\'','head_repository.full_name == github.repository','supabase-production','GREENPLUS_SUPABASE_AUTODEPLOY','supabase-migration-gate.mjs --apply','persist-credentials: false'])assert.ok(yaml.includes(s),s);
 assert.ok(!/on:\s*\n\s*push:/m.test(yaml));
 const script=readFileSync(resolve(root,'scripts/ci/supabase-migration-gate.mjs'),'utf8');
 assert.ok(script.includes('db\',\'push\',\'--linked\',\'--dry-run'));
 assert.ok(!script.includes("'--include-all'"));
 assert.ok(!script.includes("'--include-seed'"));
});
test('storage and 3 tiers are recorded, no implied S3 in Postgres volumes',()=>{
 const storage=JSON.parse(readFileSync(resolve(root,'scripts/ci/storage-contract.json'),'utf8'));
 const tiers=JSON.parse(readFileSync(resolve(root,'scripts/ci/three-tier-contract.json'),'utf8'));
 assert.deepEqual(tiers.tiers.map(x=>x.tier),['regular','pro','enterprise']);
 assert.equal(tiers.productionCutoverAllowed,false);
 assert.equal(storage.docker.objectStorageImplemented,false);
 assert.deepEqual(storage.buckets.filter(x=>x.required).map(x=>x.name),['Product-Image','Category-Image','User_Images','Post-Attachment']);
});

test('CLI 3.2 renders pending remote cells as backtick-wrapped spaces',()=>{
 const listing = 'Local | Remote | Time (UTC)\n'+rows.map((r,i)=>`\`${r.version}\` | \`${i<23?r.version:' '}\` | \`${r.version}\``).join('\n');
 const report=inspectRemoteMigrations(rows,listing);
 assert.equal(report.applied,23);
 assert.deepEqual(report.pending,rows.slice(23).map(r=>r.file));
 assert.equal(report.upToDate,false);
 assert.throws(()=>planRemoteMigrations(rows,listing),/manual deployment/);
 for(const invalid of ['`abc`','` ',' ``oops`` ','`0024x`'])
  assert.throws(()=>parseMigrationList('`0024` | '+invalid+' | `0024`'),/Unrecognized remote/);
});
