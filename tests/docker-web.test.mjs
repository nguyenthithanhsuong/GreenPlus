import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveWebTargets, buildComposeArgs, composeWebEnv, probePortal, checkContainers } from '../scripts/docker-web.mjs';

const root = resolve(import.meta.dirname, '..');

test('resolveWebTargets maps individual portals and all four portals via allowlist', () => {
  assert.deepEqual(resolveWebTargets('admin'), [{ key: 'admin', service: 'web-admin', port: 3100 }]);
  assert.deepEqual(resolveWebTargets('manager'), [{ key: 'manager', service: 'web-manager', port: 3101 }]);
  assert.deepEqual(resolveWebTargets('client'), [{ key: 'client', service: 'web-client', port: 3103 }]);
  assert.deepEqual(resolveWebTargets('shipper'), [{ key: 'shipper', service: 'web-shipper', port: 3102 }]);
  assert.deepEqual(resolveWebTargets('all').map(t => t.service), ['web-admin', 'web-manager', 'web-shipper', 'web-client']);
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
  assert.deepEqual(
    buildComposeArgs({ projectRoot: '/repo', exists: () => false, provider: 'docker-multitenant' }),
    ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.canonical-web.yml'],
  );
});

test('composeWebEnv supplies build placeholders only for build/config, never update', () => {
  const buildEnv = composeWebEnv('build', {});
  assert.equal(buildEnv.SUPABASE_SERVICE_ROLE_KEY, 'ci-build-only-not-a-real-key');
  const updateEnv = composeWebEnv('update', {});
  assert.equal(updateEnv.SUPABASE_SERVICE_ROLE_KEY, undefined);
});

test('package.json exposes per-container and all-4 Docker check, update, and build scripts', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  for (const action of ['check', 'update', 'build']) {
    assert.equal(pkg.scripts[`docker:${action}:web`], `node scripts/docker-web.mjs ${action} all`);
    for (const target of ['admin', 'manager', 'client', 'shipper']) {
      assert.equal(pkg.scripts[`docker:${action}:${target}`], `node scripts/docker-web.mjs ${action} ${target}`);
    }
  }
  assert.equal(pkg.scripts['docker:build:3tier'], 'node scripts/three-tier-docker.mjs up');
  assert.equal(pkg.scripts['docker:build:tools'], 'node scripts/docker-ops.mjs extras');
  assert.equal(pkg.scripts['docker:local:prepare'], 'node scripts/local-core.mjs prepare');
});

const admin = resolveWebTargets('admin')[0];
const response = (service, path) => ({
  ok: true, status: 200, body: { service, status: path.endsWith('health') ? 'ok' : 'ready' },
});

test('transient readiness 503 recovers only after a fresh verified health and ready pair', async () => {
  const calls = [];
  const sleeps = [];
  let readyChecks = 0;
  const result = await probePortal(admin, {
    probe: async (port, path) => {
      calls.push([port, path]);
      if (path.endsWith('ready') && ++readyChecks === 1) return { ok: false, status: 503 };
      return response(admin.service, path);
    },
    sleep: async ms => sleeps.push(ms),
  });
  assert.deepEqual(result, { ok: true, attempts: 2 });
  assert.deepEqual(calls, [[3100, '/api/health'], [3100, '/api/ready'], [3100, '/api/health'], [3100, '/api/ready']]);
  assert.deepEqual(sleeps, [1000]);
});

test('persistent dependency failure cannot pass; retries are bounded', async () => {
  let count = 0;
  const sleeps = [];
  const result = await probePortal(admin, {
    probe: async (_, path) => path.endsWith('health') ? response(admin.service, path) : (count++, { ok: false, status: 503 }),
    sleep: async ms => sleeps.push(ms),
  });
  assert.deepEqual(result, { ok: false, attempts: 3, path: '/api/ready', reason: 'HTTP 503' });
  assert.equal(count, 3);
  assert.deepEqual(sleeps, [1000, 2000]);
});

test('wrong portal, malformed readiness and authorization failure never pass or retry', async () => {
  for (const invalid of [
    { ...response('web-manager', '/api/ready') },
    { ok: true, status: 200, body: { service: 'web-admin', status: 'unavailable' } },
    { ok: false, status: 401 },
  ]) {
    const result = await probePortal(admin, {
      probe: async (_, path) => path.endsWith('health') ? response(admin.service, path) : invalid,
      sleep: async () => assert.fail('permanent failure must not retry'),
    });
    assert.equal(result.ok, false);
    assert.equal(result.attempts, 1);
  }
});

test('readiness rejects a healthy container running the other business provider', async () => {
  const result = await probePortal(admin, {
    provider: 'docker-multitenant',
    probe: async (_, path) => {
      const reply = response(admin.service, path);
      reply.body.provider = 'supabase-online';
      return reply;
    },
    sleep: async () => assert.fail('provider mismatch must not retry'),
  });
  assert.deepEqual(result, { ok: false, attempts: 1, path: '/api/ready', reason: 'unexpected or missing readiness provider' });
});

test('Docker check preserves other portals and diagnoses persistent 503 without rebuild or secret disclosure', async () => {
  const targets = resolveWebTargets('all');
  const calls = [];
  const run = (args) => {
    calls.push(args);
    if (args.includes('ps')) return JSON.stringify(targets.map(t => ({ Service: t.service, State: 'running', Health: 'healthy' })));
    if (args.includes('exec')) return JSON.stringify({localReady:503, serviceKeyConfigured:true, supabaseUrlConfigured:true, secret:'never-print-me'});
    return '';
  };
  await assert.rejects(checkContainers(targets, ['compose'], {}, {
    run, assertDocker: () => {},
    probe: async t => t.key === 'admin' ? {ok:false, attempts:3, path:'/api/ready', reason:'HTTP 503'} : {ok:true, attempts:1},
  }), error => {
    assert.match(error.message, /web-admin: \/api\/ready failed \(HTTP 503\) after 3 attempt/);
    assert.match(error.message, /inside-container \/api\/ready=503/);
    assert.doesNotMatch(error.message, /never-print-me|web-manager:|web-shipper:|web-client:/);
    return true;
  });
  assert.deepEqual(calls.map(args=>args[1]), ['config','ps','exec']);
  assert.equal(calls[2][3], 'web-admin');
});

test('ambiguous, stopped or unhealthy Docker state fails even if host endpoint responds', async () => {
  const targets = resolveWebTargets('all');
  const rows = [
    {Service:'web-admin', State:'running', Health:'healthy'},
    {Service:'web-admin', State:'running', Health:'healthy'},
    {Service:'web-manager', State:'exited'},
    {Service:'web-shipper', State:'running', Health:'unhealthy'},
    {Service:'web-client', State:'running', Health:'healthy'},
  ];
  const seen = [];
  await assert.rejects(checkContainers(targets, ['compose'], {}, {
    run: args => args.includes('ps') ? JSON.stringify(rows) : '',
    assertDocker: () => {},
    probe: async t => { seen.push(t.service); return {ok:true, attempts:1}; },
  }), /ambiguous containers[\s\S]*state=exited[\s\S]*Docker health=unhealthy/);
  assert.deepEqual(seen, ['web-shipper','web-client']);
});
