import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalDockerUpdateSteps, updateSteps } from '../scripts/dev-with-docker.mjs';
const root = resolve(import.meta.dirname, '..');

const files = opts => updateSteps(opts).map(s => `${s.script} ${s.args.join(' ')}`);
test('update runs the read-only safety gate, applies/verifies Docker once, audits inventory', () => {
  assert.deepEqual(files(), [
    'scripts/ci/dev-supabase-compatibility.mjs ',
    'scripts/three-tier-docker.mjs up',
    'scripts/ci/three-tier-parity-audit.mjs --static',
    'scripts/ci/three-tier-store-inventory.mjs ',
  ]);
  assert.match(files({ requireParity: true })[2], /--require-full-parity/);
});
test('Docker Full update prepares canonical data and identity before local extras',()=>{
 assert.deepEqual(canonicalDockerUpdateSteps(),[
  {script:'scripts/three-tier-canonical.mjs',args:['up']},
  {script:'scripts/three-tier-canonical-identity.mjs',args:['up']},
 ]);
});
test('npm dev starts existing Docker services and npm web starts only the apps, without duplicate alias', () => {
  const scripts = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).scripts;
  assert.equal(scripts.dev, 'node scripts/docker-dev.mjs');
  assert.equal(scripts['dev:all'], undefined);
  assert.equal(scripts.update, 'node scripts/dev-with-docker.mjs --update');
  assert.equal(scripts['dev:ai'], 'node scripts/docker-ops.mjs ai-start');
  assert.equal(scripts.web, 'node scripts/web-mode.mjs');
  assert.equal(scripts['dev:apps'], undefined);
  assert.equal(scripts['dev:web'], undefined);
  const wrapper = readFileSync(resolve(root, 'scripts/dev-with-docker.mjs'), 'utf8');
  assert.match(wrapper, /await runWorkspace\(\{root:projectRoot,withAI:aiConfigured\(\),webEnv\}\)/);
  assert.doesNotMatch(wrapper, /spawn\('npm run dev'/);
  assert.doesNotMatch(wrapper, /down.*(?:-v|--volumes)|supabase.*db.*push/);
  assert.match(wrapper, /await startExisting\(\)/);
  assert.match(wrapper, /connectLocalAdmin\(\{checkOnly:true\}\)/);
  assert.doesNotMatch(wrapper.split('Fast start:')[1], /runStep\(|startExtras\(/);
});
