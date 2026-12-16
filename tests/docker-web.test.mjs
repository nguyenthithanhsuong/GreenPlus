import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveWebTargets, buildComposeArgs, composeWebEnv } from '../scripts/docker-web.mjs';

const root = resolve(import.meta.dirname, '..');

test('resolveWebTargets maps individual portals and all three portals via allowlist', () => {
  assert.deepEqual(resolveWebTargets('admin'), [{ key: 'admin', service: 'web-admin', port: 3100 }]);
  assert.deepEqual(resolveWebTargets('client'), [{ key: 'client', service: 'web-client', port: 3102 }]);
  assert.deepEqual(resolveWebTargets('shipper'), [{ key: 'shipper', service: 'web-shipper', port: 3101 }]);
  assert.deepEqual(resolveWebTargets('all').map(t => t.service), ['web-admin', 'web-client', 'web-shipper']);
  assert.throws(() => resolveWebTargets('nginx'), /Invalid target/);
});

test('buildComposeArgs includes only existing env files', () => {
  assert.deepEqual(
    buildComposeArgs({ projectRoot: '/repo', exists: p => p.endsWith('.env') }),
    ['compose', '--env-file', '.env', '-f', 'docker-compose.yml'],
  );
  assert.deepEqual(
    buildComposeArgs({ projectRoot: '/repo', exists: () => true }),
    ['compose', '--env-file', '.env', '--env-file', '.env.local', '-f', 'docker-compose.yml'],
  );
  assert.deepEqual(
    buildComposeArgs({ projectRoot: '/repo', exists: () => false }),
    ['compose', '-f', 'docker-compose.yml'],
  );
});

test('composeWebEnv supplies build placeholders only for build/config, never update', () => {
  const buildEnv = composeWebEnv('build', {});
  assert.equal(buildEnv.SUPABASE_SERVICE_ROLE_KEY, 'ci-build-only-not-a-real-key');
  const updateEnv = composeWebEnv('update', {});
  assert.equal(updateEnv.SUPABASE_SERVICE_ROLE_KEY, undefined);
});

test('package.json exposes per-container and all-3 Docker check, update, and build scripts', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  for (const action of ['check', 'update', 'build']) {
    assert.equal(pkg.scripts[`docker:${action}:web`], `node scripts/docker-web.mjs ${action} all`);
    for (const target of ['admin', 'client', 'shipper']) {
      assert.equal(pkg.scripts[`docker:${action}:${target}`], `node scripts/docker-web.mjs ${action} ${target}`);
    }
  }
  assert.equal(pkg.scripts['docker:build:3tier'], 'node scripts/three-tier-docker.mjs up');
  assert.equal(pkg.scripts['docker:build:tools'], 'node scripts/docker-ops.mjs extras');
  assert.equal(pkg.scripts['docker:local:prepare'], 'node scripts/local-core.mjs prepare');
});
