import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildAiServiceSpec,
  inspectComposeService,
  resumeServicePlan,
} from '../scripts/docker-inspect.mjs';
import {
  ensureProvisionOrchestrator,
  parseDevCliArgs,
  prepareDockerMultitenantRuntime,
  prepareSupabaseOnlineRuntime,
} from '../scripts/docker-dev.mjs';
import { parseUpdateCliArgs } from '../scripts/dev-with-docker.mjs';
import {
  buildServiceRestartCommand,
  inspectPortalPort,
  restartDockerService,
  runSinglePortal,
} from '../scripts/dev-workspace.mjs';
import { inspectNextCaches, inspectDependencyCache } from '../scripts/dev-cache.mjs';
import { parsePrewarmArgs, PREWARM_MANIFEST_REL, runPrewarm } from '../scripts/dev-prewarm.mjs';

export function extractLabelFilters(args = []) {
  const filters = new Map();
  for (let i = 0; i < args.length; i++) {
    let rawFilter = null;
    if ((args[i] === '--filter' || args[i] === '-f') && typeof args[i + 1] === 'string') {
      rawFilter = args[++i];
    } else if (typeof args[i] === 'string' && args[i].startsWith('--filter=')) {
      rawFilter = args[i].slice('--filter='.length);
    } else if (typeof args[i] === 'string' && args[i].startsWith('label=')) {
      rawFilter = args[i];
    }
    if (!rawFilter || !rawFilter.startsWith('label=')) continue;
    const labelExpr = rawFilter.slice('label='.length);
    const eqIdx = labelExpr.indexOf('=');
    if (eqIdx > 0) {
      filters.set(labelExpr.slice(0, eqIdx), labelExpr.slice(eqIdx + 1));
    }
  }
  return filters;
}

async function withTcpServer(fn) {
  const server = createServer();
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  try {
    return await fn(port, server);
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    sockets.clear();
    await new Promise(resolveClose => server.close(() => resolveClose()));
  }
}

async function withHttpServer(handler, fn) {
  const server = http.createServer(handler);
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  try {
    return await fn(port, server);
  } finally {
    server.closeIdleConnections?.();
    server.closeAllConnections?.();
    for (const socket of sockets) {
      socket.destroy();
    }
    sockets.clear();
    await new Promise(resolveClose => server.close(() => resolveClose()));
  }
}

function makeDockerMock(containers = {}, { logsById = {} } = {}) {
  const calls = [];
  const stateMap = new Map(Object.entries(containers).map(([key, cfg]) => [key, structuredClone(cfg)]));

  const findMatches = (project, service) => {
    const found = [];
    for (const cfg of stateMap.values()) {
      const projectMatch = project ? cfg.project === project : true;
      const serviceMatch = service ? cfg.service === service : true;
      if (!projectMatch || !serviceMatch) continue;
      found.push(...(cfg.rows ?? [{ ID: cfg.id, Names: cfg.name, Image: cfg.image }]));
    }
    return found;
  };

  const runDocker = (args) => {
    calls.push(args);
    const cmd = args[0];

    if (cmd === 'info') {
      return '"27.4.0"';
    }

    if (cmd === 'ps') {
      const labels = extractLabelFilters(args);
      const project = labels.get('com.docker.compose.project');
      const service = labels.get('com.docker.compose.service');
      return findMatches(project, service).map(r => JSON.stringify(r)).join('\n');
    }

    if (cmd === 'inspect') {
      const ref = args[1];
      const cfg = [...stateMap.values()].find(c => c.id === ref || c.name === ref);
      if (!cfg) return '[]';
      return JSON.stringify([{
        Id: cfg.id,
        Name: `/${cfg.name}`,
        RestartCount: cfg.restartCount ?? 0,
        Image: cfg.imageId ?? 'sha256:img1234567890',
        Config: {
          Image: cfg.image,
          Env: cfg.env ?? [],
          Labels: cfg.labels ?? {},
        },
        HostConfig: {
          RestartPolicy: { Name: cfg.restartPolicy ?? 'unless-stopped' },
        },
        NetworkSettings: { Ports: cfg.ports ?? {} },
        Mounts: cfg.mounts ?? [],
        State: {
          Status: cfg.running ? 'running' : cfg.dead ? 'dead' : 'exited',
          Running: Boolean(cfg.running),
          Paused: Boolean(cfg.paused),
          Restarting: Boolean(cfg.restarting),
          Dead: Boolean(cfg.dead),
          ExitCode: cfg.exitCode ?? (cfg.running ? 0 : 137),
          Error: cfg.error ?? '',
          StartedAt: '2026-12-17T00:00:00Z',
          FinishedAt: cfg.running ? '0001-01-01T00:00:00Z' : '2026-12-17T00:00:10Z',
          ...(cfg.health ? { Health: { Status: cfg.health } } : {}),
        },
      }]);
    }

    if (cmd === 'start') {
      const ref = args[1];
      const cfg = [...stateMap.values()].find(c => c.id === ref || c.name === ref);
      if (cfg) {
        cfg.running = true;
        cfg.exitCode = 0;
        if (cfg.nextHealthOnStart) cfg.health = cfg.nextHealthOnStart;
      }
      return ref;
    }

    if (cmd === 'logs') {
      const ref = args.at(-1);
      return logsById[ref] ?? 'fatal: simulated failure Bearer secret_token_12345';
    }

    if (cmd === 'exec') {
      return '';
    }

    assert.fail(`Unexpected build/compose command during startup: docker ${args.join(' ')}`);
  };

  return { calls, runDocker, stateMap };
}

test('1. healthy container reuse never restarts, builds, or runs compose up', async () => {
  const { calls, runDocker } = makeDockerMock({
    db: {
      id: 'aaaa1111bbbb2222cccc3333',
      name: 'greenplus-three-tier-catalog-db-1',
      project: 'greenplus-three-tier',
      service: 'catalog-db',
      image: 'postgres:16-alpine',
      running: true,
      health: 'healthy',
    },
  });

  const spec = {
    project: 'greenplus-three-tier',
    service: 'catalog-db',
    configuredImage: 'postgres:16-alpine',
    required: true,
    probe: async () => ({ ready: true, detail: 'pg_isready OK' }),
  };

  const result = await resumeServicePlan([[spec]], { runDocker, delay: async () => {} });
  assert.equal(result.snapshots['catalog-db'].action, 'reused');
  assert.equal(result.snapshots['catalog-db'].status, 'HEALTHY');
  assert.equal(result.snapshots['catalog-db'].cacheStatus, 'CONTAINER_REUSED');
  assert.ok(!calls.some(c => ['start', 'restart', 'build', 'compose'].includes(c[0])));
});

test('2. stopped container resumes via docker start in dependency stage order', async () => {
  const { calls, runDocker } = makeDockerMock({
    db: {
      id: '111111111111aaaa',
      name: 'catalog-db-1',
      project: 'greenplus-three-tier',
      service: 'catalog-db',
      image: 'postgres:16-alpine',
      running: false,
      health: 'healthy',
    },
    gw: {
      id: '222222222222bbbb',
      name: 'canonical-gateway-1',
      project: 'greenplus-three-tier',
      service: 'canonical-gateway',
      image: 'greenplus-three-tier-canonical-gateway',
      running: false,
      health: 'healthy',
    },
  });

  const stages = [
    [{
      project: 'greenplus-three-tier',
      service: 'catalog-db',
      configuredImage: 'postgres:16-alpine',
      required: true,
      probe: async () => ({ ready: true, detail: 'db ready' }),
    }],
    [{
      project: 'greenplus-three-tier',
      service: 'canonical-gateway',
      dependsOn: ['catalog-db'],
      required: true,
      probe: async () => ({ ready: true, detail: 'gateway ready' }),
    }],
  ];

  const result = await resumeServicePlan(stages, { runDocker, delay: async () => {} });
  assert.deepEqual(
    calls.filter(c => c[0] === 'start').map(c => c[1]),
    ['111111111111aaaa', '222222222222bbbb'],
  );
  assert.equal(result.snapshots['catalog-db'].action, 'resumed');
  assert.equal(result.snapshots['canonical-gateway'].dependencyState, 'ready');
});

test('3. missing required container fails cleanly without triggering docker build or compose up', async () => {
  const { calls, runDocker } = makeDockerMock({});
  const spec = {
    project: 'greenplus-three-tier',
    service: 'canonical-gateway',
    required: true,
    recoveryCommand: 'npm run update',
  };

  await assert.rejects(
    resumeServicePlan([[spec]], { runDocker }),
    /MISSING.*npm run update/s,
  );
  assert.ok(calls.every(c => c[0] === 'ps'));
});

test('4. unhealthy container collects redacted logs, exit code, and root-cause hint', async () => {
  const { runDocker } = makeDockerMock(
    {
      gw: {
        id: 'deadbeef12345678',
        name: 'canonical-gateway-1',
        project: 'greenplus-three-tier',
        service: 'canonical-gateway',
        image: 'greenplus-three-tier-canonical-gateway',
        running: true,
        health: 'unhealthy',
        exitCode: 1,
      },
    },
    { logsById: { deadbeef12345678: 'ERROR connect postgres://user:supersecret@db:5432/app' } },
  );

  const spec = {
    project: 'greenplus-three-tier',
    service: 'canonical-gateway',
    required: true,
    recoveryCommand: 'npm run update',
  };

  let caught = null;
  try {
    await resumeServicePlan([[spec]], { runDocker, delay: async () => {} });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught);
  assert.match(caught.message, /canonical-gateway/);
  assert.equal(caught.diagnostics.shortId, 'deadbeef1234');
  assert.equal(caught.diagnostics.health, 'unhealthy');
  assert.match(caught.diagnostics.logs.join('\n'), /\[REDACTED\]@db:5432/);
  assert.doesNotMatch(caught.diagnostics.logs.join('\n'), /supersecret/);
});

test('5. duplicate Compose service containers are detected before any start command', async () => {
  const { calls, runDocker } = makeDockerMock({
    gw: {
      id: '111111111111',
      name: 'gw-a',
      project: 'greenplus-three-tier',
      service: 'canonical-gateway',
      rows: [
        { ID: '111111111111', Names: 'gw-a', Image: 'gw' },
        { ID: '222222222222', Names: 'gw-b', Image: 'gw' },
      ],
    },
  });

  const snap = inspectComposeService(
    { project: 'greenplus-three-tier', service: 'canonical-gateway', required: true },
    { runDocker },
  );
  assert.equal(snap.status, 'ERROR');
  assert.equal(snap.errorCode, 'DUPLICATE_CONTAINERS');
  assert.deepEqual(snap.duplicateIds, ['111111111111', '222222222222']);
  assert.ok(!calls.some(c => c[0] === 'start'));
});

test('6. image or AI env mismatch is reported as NEEDS_UPDATE without recreation', () => {
  const { calls, runDocker } = makeDockerMock({
    db: {
      id: 'aaabbbcccddd',
      name: 'full-shared-db-1',
      project: 'greenplus-three-tier',
      service: 'full-shared-db',
      image: 'postgres:15-alpine',
      running: true,
      health: 'healthy',
    },
    ai: {
      id: 'eeefff111222',
      name: 'greenplus-services-ai-assist-1',
      project: 'greenplus-services',
      service: 'ai-assist',
      image: 'greenplus/ai-assist:local',
      running: true,
      health: 'healthy',
      env: ['AI_SERVICE_KEY=old_key', 'AI_LLM_URL=', 'AI_LLM_KEY=', 'AI_LLM_MODEL='],
      labels: { 'com.greenplus.ai-source-hash': 'hash-1' },
    },
  });

  const dbSnap = inspectComposeService(
    { project: 'greenplus-three-tier', service: 'full-shared-db', configuredImage: 'postgres:17-alpine' },
    { runDocker },
  );
  assert.equal(dbSnap.status, 'NEEDS_UPDATE');
  assert.match(dbSnap.reason, /Image mismatch/);

  const aiSpec = buildAiServiceSpec({
    aiConfigured: true,
    aiEnv: { GREENPLUS_AI_SERVICE_KEY: 'n'.repeat(40), GREENPLUS_AI_SOURCE_HASH: 'hash-1' },
  });
  const aiSnap = inspectComposeService(aiSpec, { runDocker });
  assert.equal(aiSnap.status, 'NEEDS_UPDATE');
  assert.equal(aiSnap.recoveryCommand, 'npm run docker:ai:update');
  assert.ok(calls.every(c => c[0] === 'ps' || c[0] === 'inspect'));
});

test('7. optional AI never blocks Supabase Online startup (disabled, missing, or daemon down)', async () => {
  const webEnv = {
    GREENPLUS_BACKEND: 'supabase-online',
    GREENPLUS_DOCKER: 'false',
    GREENPLUS_AI_RUNTIME: 'docker',
  };

  const downResult = await prepareSupabaseOnlineRuntime({
    rootDir: 'C:\\repo',
    base: {},
    webEnv: { ...webEnv },
    aiIsConfigured: true,
    runDocker: () => { throw new Error('daemon not running'); },
    inspectDeps: () => ({ status: 'HIT', portalsReady: {}, hint: '' }),
    inspectNext: () => ({
      'web-admin': { status: 'HIT' },
      'web-manager': { status: 'HIT' },
      'web-shipper': { status: 'HIT' },
      'web-client': { status: 'HIT' },
    }),
    log: () => {},
    warn: () => {},
  });

  assert.equal(downResult.withAI, false);
  assert.equal(downResult.withLab, false);
  assert.equal(downResult.webEnv.GREENPLUS_AI_RUNTIME, 'serverless');

  const missingResult = await prepareSupabaseOnlineRuntime({
    rootDir: 'C:\\repo',
    base: {},
    webEnv: { ...webEnv },
    aiIsConfigured: true,
    aiEnv: { GREENPLUS_AI_SERVICE_KEY: 's'.repeat(40), GREENPLUS_AI_SOURCE_HASH: 'h1' },
    runDocker: makeDockerMock({}).runDocker,
    inspectDeps: () => ({ status: 'HIT', portalsReady: {}, hint: '' }),
    inspectNext: () => ({
      'web-admin': { status: 'HIT' },
      'web-manager': { status: 'HIT' },
      'web-shipper': { status: 'HIT' },
      'web-client': { status: 'HIT' },
    }),
    log: () => {},
    warn: () => {},
  });

  assert.equal(missingResult.withAI, false);
  assert.equal(missingResult.webEnv.GREENPLUS_AI_RUNTIME, 'serverless');
  assert.equal(missingResult.snapshots['ai-assist'].status, 'MISSING');
});

test('8. optional AI does not trigger Docker build during Docker Multitenant startup', async () => {
  const calls = [];
  const webEnv = {
    GREENPLUS_BACKEND: 'docker-multitenant',
    GREENPLUS_DOCKER: 'true',
    GREENPLUS_CANONICAL_GATEWAY_KEY: 'a'.repeat(64),
    GREENPLUS_STORAGE_HTTP_KEY: 'b'.repeat(64),
    GREENPLUS_AI_RUNTIME: 'docker',
  };

  const result = await prepareDockerMultitenantRuntime({
    rootDir: 'C:\\repo',
    base: {},
    webEnv,
    aiIsConfigured: true,
    aiEnv: { GREENPLUS_AI_SERVICE_KEY: 's'.repeat(40), GREENPLUS_AI_SOURCE_HASH: 'new-hash' },
    runDocker: (args) => {
      calls.push(args);
      if (args[0] === 'info') return '"27.4.0"';
      return '';
    },
    inspectDeps: () => ({ status: 'HIT', portalsReady: {}, hint: '' }),
    inspectNext: () => ({
      'web-admin': { status: 'COLD' },
      'web-manager': { status: 'COLD' },
      'web-shipper': { status: 'COLD' },
      'web-client': { status: 'COLD' },
    }),
    resumePlan: async (stages) => {
      assert.ok(stages.flat().some(s => s.service === 'ai-assist' && s.optional === true));
      return {
        snapshots: {
          'catalog-db': { service: 'catalog-db', status: 'HEALTHY', health: 'healthy', action: 'reused', startupDurationMs: 5 },
          'ai-assist': { service: 'ai-assist', status: 'MISSING', health: 'none', reason: 'Missing AI container', startupDurationMs: 1 },
        },
        list: [],
      };
    },
    resumeDynamic: () => ({ checked: true, reused: [], resumed: [] }),
    ensureProvisioner: async () => ({ mode: 'started', url: 'http://127.0.0.1:4210/v1/provision', server: { close() {} } }),
    log: () => {},
    warn: () => {},
  });

  assert.equal(result.withAI, false);
  assert.equal(result.webEnv.GREENPLUS_AI_RUNTIME, 'serverless');
  assert.ok(calls.every(c => !c.includes('build') && !c.includes('compose')));
});

test('9. Provision Orchestrator rejects listen/foreign failure and reuses verified healthy instance', async () => {
  await assert.rejects(
    ensureProvisionOrchestrator({
      port: 4210,
      createServerFn: () => {
        const s = new http.Server();
        s.listen = () => {
          queueMicrotask(() => s.emit('error', Object.assign(new Error('permission denied'), { code: 'EACCES' })));
          return s;
        };
        return s;
      },
    }),
    /failed to listen/i,
  );

  await withHttpServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: 'unrelated-app' }));
    },
    async foreignPort => {
      await assert.rejects(
        ensureProvisionOrchestrator({
          port: foreignPort,
          createServerFn: () => http.createServer(),
        }),
        /occupied by a non-GreenPlus process/,
      );
    },
  );

  await withHttpServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'live', service: 'canonical-provision-orchestrator' }));
    },
    async provPort => {
      const res = await ensureProvisionOrchestrator({
        port: provPort,
        createServerFn: () => http.createServer(),
      });
      assert.equal(res.mode, 'reused');
      assert.equal(res.url, `http://127.0.0.1:${provPort}/v1/provision`);
    },
  );
});

test('10. occupied portal port distinguishes verified portal reuse from foreign collision', async () => {
  await withHttpServer(
    (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/api/health') {
        res.end(JSON.stringify({ status: 'ok', service: 'web-admin' }));
        return;
      }
      res.end(JSON.stringify({ status: 'ready', service: 'web-admin', provider: 'supabase-online' }));
    },
    async adminPort => {
      const state = await inspectPortalPort(adminPort, 'web-admin', { provider: 'supabase-online' });
      assert.equal(state.status, 'EXISTING_PORTAL');
      assert.equal(state.ready, true);
      const wrongProvider = await inspectPortalPort(adminPort, 'web-admin', { provider: 'docker-multitenant' });
      assert.equal(wrongProvider.status, 'COLLISION');
      assert.equal(wrongProvider.ready, false);
    },
  );

  await withTcpServer(async foreignPort => {
    const collision = await inspectPortalPort(foreignPort, 'web-shipper', { timeoutMs: 250 });
    assert.equal(collision.status, 'COLLISION');
    await assert.rejects(
      runSinglePortal({
        root: process.cwd(),
        task: { name: 'web-shipper', port: foreignPort },
        bin: 'unused',
        webEnv: {},
        inspectPort: (port, expected) => inspectPortalPort(port, expected, { timeoutMs: 250 }),
      }),
      /already occupied/,
    );
  });
});

test('11 & 12. incremental prewarm skips unchanged portals and isolates cache invalidation per portal', async () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'gp-prewarm-'));
  try {
    mkdirSync(join(rootDir, 'packages/supabase-shared'), { recursive: true });
    writeFileSync(join(rootDir, 'package.json'), '{"name":"gp-test"}\n');
    writeFileSync(join(rootDir, 'package-lock.json'), '{"lockfileVersion":3}\n');
    writeFileSync(join(rootDir, 'packages/supabase-shared/package.json'), '{"name":"shared"}\n');

    for (const portal of ['web-admin', 'web-manager', 'web-shipper', 'web-client']) {
      mkdirSync(join(rootDir, portal, 'src/app/dashboard'), { recursive: true });
      mkdirSync(join(rootDir, portal, '.next/dev/cache'), { recursive: true });
      writeFileSync(join(rootDir,portal,'.next/dev/cache/compiler.bin'),'cache bytes');
      writeFileSync(join(rootDir, portal, 'package.json'), `{"name":"${portal}"}\n`);
      writeFileSync(join(rootDir, portal, 'next.config.ts'), 'export default {};\n');
      writeFileSync(join(rootDir, portal, 'src/app/page.tsx'), `export default function Home(){return "${portal}";}\n`);
      writeFileSync(join(rootDir, portal, 'src/app/dashboard/page.tsx'), `export default function Dash(){return "${portal}-dash";}\n`);
    }

    const warmedRuns = [];
    const warmMock = async (portal, route) => {
      warmedRuns.push(`${portal.directory}:${route}`);
      return { status: 'WARMED', elapsed: 10, detail: 'HTTP 200' };
    };

    const manifestPath = join(rootDir, PREWARM_MANIFEST_REL);
    const first = await runPrewarm({
      rootDir,
      argv: [],
      env: { NODE_ENV: 'development', SUPABASE_SERVICE_ROLE_KEY: 'top_secret_never_persist' },
      manifestPath,
      waitFn: async () => true,
      warmFn: warmMock,
      log: () => {},
    });

    assert.equal(first.summary.WARMED, 8);
    assert.ok(existsSync(manifestPath));
    assert.doesNotMatch(readFileSync(manifestPath, 'utf8'), /top_secret_never_persist/);

    // Second run with zero changes skips all 3 portals completely.
    warmedRuns.length = 0;
    const second = await runPrewarm({
      rootDir,
      argv: [],
      env: { NODE_ENV: 'development', SUPABASE_SERVICE_ROLE_KEY: 'top_secret_never_persist' },
      manifestPath,
      waitFn: async () => true,
      warmFn: warmMock,
      log: () => {},
    });
    assert.equal(second.summary.WARMED, 0);
    assert.equal(second.summary.CACHED, 8);
    assert.deepEqual(warmedRuns, []);

    // Modifying a route in web-admin only invalidates that route in web-admin; web-shipper & web-client stay cached.
    writeFileSync(join(rootDir, 'web-admin/src/app/dashboard/page.tsx'), 'export default function Dash(){return "v2";}\n');
    const third = await runPrewarm({
      rootDir,
      argv: [],
      env: { NODE_ENV: 'development' },
      manifestPath,
      waitFn: async () => true,
      warmFn: warmMock,
      log: () => {},
    });
    assert.deepEqual(warmedRuns, ['web-admin:/dashboard', 'web-manager:/', 'web-manager:/dashboard']);
    assert.equal(third.portalReports['web-shipper'].status, 'CACHED');
    assert.equal(third.portalReports['web-client'].status, 'CACHED');

    const nextReport = inspectNextCaches(rootDir);
    assert.equal(nextReport['web-admin'].status, 'HIT');
    assert.equal(nextReport['web-shipper'].status, 'HIT');
    assert.equal(nextReport['web-client'].status, 'HIT');

    // Even an unchanged manifest must not report a hit after cache loss.
    rmSync(join(rootDir,'web-client','.next/dev/cache'),{recursive:true,force:true});
    warmedRuns.length=0;
    const cold=await runPrewarm({rootDir,argv:[],env:{NODE_ENV:'development'},manifestPath,waitFn:async()=>true,warmFn:warmMock,log:()=>{}});
    assert.deepEqual(warmedRuns,['web-client:/','web-client:/dashboard']);
    assert.equal(cold.summary.WARMED,2);

    // Missing node_modules is detected cleanly without auto-installing.
    const depsReport = inspectDependencyCache(rootDir, { persistIfUnrecorded: false, npmVersion: '10.5.0' });
    assert.equal(depsReport.status, 'MISSING');
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
});

test('13. CLI argument parsing works consistently across dev, update, and prewarm', () => {
  assert.deepEqual(parseDevCliArgs([]), { portal: null, prewarm: false });
  assert.deepEqual(parseDevCliArgs(['--portal=admin', '--prewarm']), { portal: 'admin', prewarm: true });
  assert.throws(() => parseDevCliArgs(['--portal=invalid']), /Use npm run dev/);

  assert.deepEqual(parseUpdateCliArgs([]), { update: false, portal: null });
  assert.deepEqual(parseUpdateCliArgs(['--update']), { update: true, portal: null });
  assert.deepEqual(parseUpdateCliArgs(['--portal=shipper']), { update: false, portal: 'shipper' });
  assert.throws(() => parseUpdateCliArgs(['--bogus']), /npm run update/);

  assert.deepEqual(parsePrewarmArgs(['--all', '--portal=client', '--force']), { all: true, force: true, portal: 'client' });
});

test('14. TUI single-service restart never invokes docker compose up or image build', () => {
  const aiCmd = buildServiceRestartCommand({ name: 'ai', service: 'ai-assist' });
  assert.equal(aiCmd[0], 'docker');
  assert.equal(aiCmd.at(-2), 'restart');
  assert.equal(aiCmd.at(-1), 'ai-assist');
  assert.ok(!aiCmd.includes('--build'));
  assert.ok(!aiCmd.includes('up'));

  const executed = [];
  restartDockerService(
    { name: 'docker', service: 'canonical-gateway' },
    {
      root: 'C:\\repo',
      env: {},
      run: (cmd, args) => {
        executed.push([cmd, ...args]);
        return { status: 0, stdout: 'canonical-gateway\n', stderr: '' };
      },
    },
  );
  assert.equal(executed.length, 1);
  assert.ok(executed[0].includes('restart'));
  assert.ok(!executed[0].includes('--build'));
  assert.ok(!executed[0].includes('up'));
});

test('15. Compose label filter parsing distinguishes project and service labels with multiple equals signs', () => {
  const parsed = extractLabelFilters([
    'ps',
    '-a',
    '--filter',
    'label=com.docker.compose.project=greenplus-three-tier',
    '--filter',
    'label=com.docker.compose.service=canonical-gateway',
    '--filter=label=com.greenplus.tag=a=b=c',
  ]);
  assert.equal(parsed.get('com.docker.compose.project'), 'greenplus-three-tier');
  assert.equal(parsed.get('com.docker.compose.service'), 'canonical-gateway');
  assert.equal(parsed.get('com.greenplus.tag'), 'a=b=c');

  const { runDocker } = makeDockerMock({
    svcA: {
      id: 'aaaa00001111',
      name: 'projA-gw',
      project: 'greenplus-three-tier',
      service: 'canonical-gateway',
      image: 'gw',
      running: true,
      health: 'healthy',
    },
    svcB: {
      id: 'bbbb00002222',
      name: 'projB-gw',
      project: 'other-project',
      service: 'canonical-gateway',
      image: 'gw',
      running: true,
      health: 'healthy',
    },
  });

  const snap = inspectComposeService(
    { project: 'greenplus-three-tier', service: 'canonical-gateway' },
    { runDocker },
  );
  assert.equal(snap.status, 'HEALTHY');
  assert.equal(snap.containerId, 'aaaa00001111');
});
