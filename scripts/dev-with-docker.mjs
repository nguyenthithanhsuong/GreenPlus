/** Local dev workflow: start existing services and web TUI; explicit --update reconciles Docker.
 * `npm run web` bypasses Docker.
 * No remote Supabase SQL push, PostgreSQL major upgrade, volume reset or production cutover.
 */
import { spawnSync } from 'node:child_process';
import { selectBackend, assertApplicationBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startExtras, startExisting, aiConfigured, startAI, prepareAI } from './docker-ops.mjs';
import { connectLocalAdmin } from './three-tier-connect-admin.mjs';
import { runWorkspace } from './dev-workspace.mjs';
import { syncDependencyCache } from './dev-cache.mjs';
import {rootEnv,localRequested,prepareLocalCore,readLocalCore,localWebEnv} from './local-core.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');


// Fail before any Docker mutation if an incremental ZIP was applied without its
// required companion files. This catches the 17 Nov split-patch regression.
const requiredDevAllFiles = [
  'scripts/ci/dev-supabase-compatibility.mjs',
  'scripts/ci/supabase-migration-gate.mjs',
  'scripts/ci/migration-safety.mjs',
  'scripts/ci/supabase-migrations.lock.json',
  'scripts/ci/check-storage.mjs',
  'scripts/ci/storage-contract.json',
  'scripts/ci/three-tier-contract.json',
  'scripts/ci/three-tier-parity-audit.mjs',
  'scripts/ci/three-tier-store-inventory.mjs',
  'scripts/three-tier-docker.mjs',
  'scripts/docker-ops.mjs',
  'scripts/docker-tenant-worker.mjs',
  'scripts/docker-automation-check.mjs',
  'docker/three-tier/compose.storage.yaml',
  'docker/three-tier/compose.db-admin.yaml',
  'docker/three-tier/sql/catalog/003_automation.sql',
  'docker/three-tier/sql/catalog/004_dynamic_lifecycle.sql',
  'scripts/three-tier-full-schema.mjs',
  'scripts/repair-three-tier-parity.mjs',
  'scripts/repair-three-tier-commerce.mjs',
  'scripts/three-tier-connect-admin.mjs',
  'docker/three-tier/compose.yaml',
  'docker/three-tier/compose.full-schema.yaml',
  'docker/three-tier/full-schema/bootstrap.sql',
  'docker/three-tier/full-schema/manifest.json',
  'docker/three-tier/sql/shared/005_rbac_audit_promotions.sql',
  'docker/three-tier/sql/enterprise-a/005_rbac_audit_promotions.sql',
  'docker/three-tier/sql/enterprise-b/005_rbac_audit_promotions.sql',
  'supabase/config.toml',
  'supabase/migrations/0026_atomic_checkout_coordinates.sql',
  'supabase/migrations/0027_atomic_order_cancellation.sql',
  'supabase/migrations/0028_routed_checkout.sql',
  'supabase/migrations/0029_online_payment_lifecycle.sql',
  'packages/supabase-shared/src/server-transport.mjs',
  'web-admin/src/app/api/storage/signed-upload/route.ts',
  'web-manager/package.json',
  'web-manager/src/app/api/health/route.ts',
  'packages/supabase-shared/src/staff-surface.mjs',
  'scripts/sync-manager-routes.mjs',
];

export function assertDevAllFiles() {
  const missing = requiredDevAllFiles.filter(relative => !existsSync(resolve(projectRoot, relative)));
  const manifest = resolve(projectRoot, 'docker/three-tier/full-schema/manifest.json');
  if (existsSync(manifest)) {
    try {
      const migrations = JSON.parse(readFileSync(manifest, 'utf8')).migrations;
      if (!Array.isArray(migrations) || migrations.length !== 29) throw Error('expected 29 reviewed migration entries');
      for (const item of migrations) {
        if (typeof item.name !== 'string' || !/^\d{4}_[\w-]+\.sql$/.test(item.name)) throw Error('invalid migration file name');
        const filename = `supabase/migrations/${item.name}`;
        if (!existsSync(resolve(projectRoot, filename))) missing.push(filename);
      }
    } catch (error) {
      throw Error(`Invalid Docker migration manifest: ${error.message}. Restore the complete GreenPlus recovery patch.`);
    }
  }
  if (missing.length) {
    throw Error(`Incomplete GreenPlus migration patch; missing ${missing.length} required file(s):\n - ${missing.join('\n - ')}\nApply the consolidated DevAll recovery patch in the project root before retrying.`);
  }
  return requiredDevAllFiles.length + 26;
}

export function updateSteps({ requireParity = false } = {}) {
  return [
    { script: 'scripts/ci/dev-supabase-compatibility.mjs', args: [] },
    // `up` applies and verifies SQL, role grants, RLS, and authenticated smoke.
    { script: 'scripts/three-tier-docker.mjs', args: ['up'] },
    // The live full-schema verification is already included in `up`.
    { script: 'scripts/ci/three-tier-parity-audit.mjs', args: ['--static', ...(requireParity ? ['--require-full-parity'] : [])] },
    { script: 'scripts/ci/three-tier-store-inventory.mjs', args: [] },
  ];
}

export function canonicalDockerUpdateSteps(){
  return [
    {script:'scripts/three-tier-canonical.mjs',args:['up']},
    {script:'scripts/three-tier-canonical-identity.mjs',args:['up']},
  ];
}

function runStep({ script, args }, index, total, local = false, env = rootEnv()) {
  console.log(`[GreenPlus] Update ${index + 1}/${total}: ${script} ${args.join(' ')}`);
  if (script === 'scripts/three-tier-docker.mjs' || script === 'scripts/three-tier-full-schema.mjs') {
    // Check before Docker bootstrap generates any local secrets or changes volumes.
    const docker = spawnSync('docker', ['version'], { cwd: projectRoot, encoding: 'utf8', timeout: 30000, windowsHide: true });
    if (docker.error || docker.status !== 0)
      throw Error('Docker Desktop/CLI is not ready. Start Docker Desktop and retry; no Docker migration was attempted.');
  }
  const timeout = script === 'scripts/three-tier-canonical.mjs' ? 1800000 : (script === 'scripts/three-tier-docker.mjs' && args[0] === 'up') || (script === 'scripts/three-tier-full-schema.mjs' && !args.includes('--check')) ? 1500000 : 240000;
  const result = spawnSync(process.execPath, [resolve(projectRoot, script), ...args], {
    cwd: projectRoot, stdio: 'inherit', timeout, windowsHide: true,
    env: local ? {...env,GREENPLUS_DEV_SUPABASE_REMOTE_CHECK:"off",GREENPLUS_DEV_SUPABASE_STORAGE_LIVE:"false"} : env,
  });
  if (result.error || result.status !== 0)
    throw Error(`${script} ${args.join(' ')} failed: ${result.error?.message || `exit ${result.status}`}. No Docker volumes were removed.`);
}

export function parseUpdateCliArgs(args = []) {
  let update = false;
  let portal = null;
  for (const arg of args) {
    if (arg === '--update') {
      if (update) throw Error('Duplicate --update flag.');
      update = true;
      continue;
    }
    const match = String(arg).match(/^--portal=(admin|manager|client|shipper)$/);
    if (match) {
      if (portal) throw Error('Specify at most one --portal=admin|manager|client|shipper flag.');
      portal = match[1];
      continue;
    }
    throw Error('Use npm run dev [-- --portal=admin|manager|client|shipper] or npm run update.');
  }
  return { update, portal };
}

async function main() {
  if (process.env.CI === 'true' || process.env.NODE_ENV === 'production')
    throw Error('dev is local-only; it must not run in CI or production.');
  const { update: isUpdate, portal } = parseUpdateCliArgs(process.argv.slice(2));
  const base = rootEnv();
  if (base.GREENPLUS_LOCAL_DATA_DIR) process.env.GREENPLUS_LOCAL_DATA_DIR=base.GREENPLUS_LOCAL_DATA_DIR;
  const provider = selectBackend(base);
  if (provider === 'docker-multitenant') {
    if (isUpdate) {
      syncDependencyCache(projectRoot);
      const steps=canonicalDockerUpdateSteps();
      for(const [index,step] of steps.entries())runStep(step,index,steps.length);
      startExtras();
      return;
    }
    assertApplicationBackend(base);
  }
  if (provider === 'supabase-online') {
    if (isUpdate) {
      syncDependencyCache(projectRoot);
      runStep({script:'scripts/ci/dev-supabase-compatibility.mjs',args:[]},0,1);
      return;
    }
    const webEnv={...base,GREENPLUS_BACKEND:'supabase-online',GREENPLUS_DOCKER:'false',GREENPLUS_TENANCY_DEMO:'false',GREENPLUS_DOCKER_REMOTE_ENABLED:'false',GREENPLUS_DOCKER_INTERNAL_ENABLED:'false',GREENPLUS_TENANT_DATA_READ_PRODUCTS:'false',GREENPLUS_TENANT_DATA_READ_CATEGORIES:'false',GREENPLUS_AI_RUNTIME:'serverless'};
    await runWorkspace({root:projectRoot,withAI:false,withLab:false,portal,webEnv});return;
  }
  const local = localRequested(base);
  const update = isUpdate;
  const lab = !local || base.GREENPLUS_DOCKER_LAB === 'true';
  if (update) {
    syncDependencyCache(projectRoot);
    if(local) await prepareLocalCore();
    if(!lab){if(base.GREENPLUS_LOCAL_AI==='true')prepareAI();console.log('[GreenPlus] Local core updated; lab is opt-in. Run npm run dev.');return;}
    assertDevAllFiles();
    const steps = updateSteps({requireParity: process.env.GREENPLUS_DEV_REQUIRE_FULL_PARITY === 'true'});
    for (const [index, step] of steps.entries()) runStep(step,index,steps.length,local);
    startExtras();
    await startExisting(); // lightweight readiness only, including the newly prepared services
    await connectLocalAdmin({checkOnly:true});
    console.log('[GreenPlus] Update complete. Local Docker reconciled; no remote writes. Run npm run dev.');
    return;
  }
  console.log('[GreenPlus] Fast start: existing Docker containers only. Use npm run update for synchronization.');
  if(local&&!lab){const webEnv={...localWebEnv(base,await readLocalCore()),GREENPLUS_TENANCY_DEMO:'false',GREENPLUS_AI_RUNTIME:'serverless'};let withAI=false;if(base.GREENPLUS_LOCAL_AI==='true'){try{startAI();withAI=true;webEnv.GREENPLUS_AI_RUNTIME='docker';webEnv.GREENPLUS_AI_SERVICE_URL='http://127.0.0.1:8100';}catch{console.warn('[GreenPlus] Optional AI Docker unavailable; using serverless AI. Run npm run docker:ai:update.');}}console.log('[GreenPlus] Lean Local core: no lab/worker containers started; AI='+webEnv.GREENPLUS_AI_RUNTIME);await runWorkspace({root:projectRoot,withAI,withLab:false,portal,webEnv});return;}
  await startExisting();
  await connectLocalAdmin({checkOnly:true});
  console.log('[GreenPlus] Starting ordered workspace: Admin, Shipper, Client, Docker and service logs...');
  const webEnv = local ? localWebEnv(rootEnv(), await readLocalCore()) : {...rootEnv(),GREENPLUS_DOCKER:"false",GREENPLUS_TENANCY_DEMO:"false",GREENPLUS_DOCKER_REMOTE_ENABLED:"false",GREENPLUS_TENANT_DATA_READ_PRODUCTS:"false",GREENPLUS_TENANT_DATA_READ_CATEGORIES:"false"};
  console.log(`[GreenPlus] Core backend: ${local ? "Supabase Local (Docker)" : "Supabase configured in root env"}`);
  if(portal)await runWorkspace({root:projectRoot,withAI:aiConfigured(),portal,webEnv});
  else await runWorkspace({root:projectRoot,withAI:aiConfigured(),webEnv});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`[GreenPlus] BLOCKED: ${error.message}`);
    console.error('[GreenPlus] If services are missing or outdated: npm run update.');
    console.error('[GreenPlus] For web-only development: npm run web (does not update/check Docker).');
    process.exitCode = 1;
  });
}
