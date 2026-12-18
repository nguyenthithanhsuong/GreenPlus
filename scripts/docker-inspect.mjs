/** Precise per-container Docker inspection, readiness probes, and non-destructive resume logic. */
import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { aiRuntimeConfigurationMatches } from './docker-ops.mjs';

export function defaultRunDocker(args, options = {}) {
  const { input, ...spawnOptions } = options;
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 30000,
    windowsHide: true,
    ...spawnOptions,
    ...(input !== undefined ? { input } : {}),
  });
  if (result.error) {
    throw new Error(`Docker command failed (${args[0]}): ${result.error.message}`);
  }
  if (result.status !== 0) {
    const stderr = String(result.stderr ?? '').trim();
    throw new Error(`Docker command failed (${args.join(' ')}): ${stderr || `exit ${result.status}`}`);
  }
  return result.stdout ?? '';
}

export function defaultCheckTcp(port, host = '127.0.0.1', timeoutMs = 1500) {
  return new Promise(resolveTcp => {
    const socket = createConnection({ host, port });
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveTcp(ok);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function redactText(text) {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/(postgres(?:ql)?:\/\/)[^@\s]+@/gi, '$1[REDACTED]@')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]')
    .replace(/\bgp(?:c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_SESSION]')
    .replace(/((?:password|secret|token|api_key|service_role_key|gateway_key|identity_key)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, '$1[REDACTED]');
}

function parseJsonLines(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  return trimmed
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

function formatPorts(portBindings = {}) {
  const list = [];
  for (const [containerPort, bindings] of Object.entries(portBindings ?? {})) {
    if (!Array.isArray(bindings) || bindings.length === 0) {
      list.push(containerPort);
      continue;
    }
    for (const binding of bindings) {
      const hostIp = binding?.HostIp || '0.0.0.0';
      const hostPort = binding?.HostPort || '';
      list.push(hostPort ? `${hostIp}:${hostPort}->${containerPort}` : containerPort);
    }
  }
  return list;
}

function formatMounts(mounts = []) {
  return (mounts ?? []).map(m => ({
    type: m?.Type ?? 'unknown',
    name: m?.Name ?? null,
    source: m?.Source ?? null,
    destination: m?.Destination ?? null,
    rw: m?.RW !== false,
  }));
}

function normalizeImageName(image) {
  if (!image) return '';
  return String(image).trim().replace(/:latest$/, '');
}

function normalizeLifecycleState(state = {}) {
  if (state.Dead) return 'dead';
  if (state.Paused) return 'paused';
  if (state.Restarting) return 'restarting';
  if (state.Running) return 'running';
  return 'stopped';
}

function normalizeHealth(state = {}) {
  const status = state?.Health?.Status;
  if (status === 'healthy' || status === 'starting' || status === 'unhealthy') return status;
  return 'none';
}

export function checkDockerDaemon({ runDocker = defaultRunDocker } = {}) {
  try {
    const out = runDocker(['info', '--format', '{{json .ServerVersion}}'], { timeout: 10000 });
    const serverVersion = String(out ?? '').trim().replace(/^"|"$/g, '') || 'unknown';
    return { available: true, serverVersion, error: null };
  } catch (error) {
    return {
      available: false,
      serverVersion: null,
      error: error?.message || 'Docker daemon is unavailable',
    };
  }
}

export function buildCanonicalServiceSpecs({
  aiEnv = {},
  aiConfigured = false,
  requireAI = false,
  includeExtras = true,
  requireDbAdmin = false,
  gatewayKey = '',
  storageKey = '',
  strictAiSourceHash = false,
} = {}) {
  const canonicalProject = 'greenplus-three-tier';
  const servicesProject = 'greenplus-services';

  const makeDbProbe = (containerFallback, dbName) => async ({ snapshot, runDocker }) => {
    const target = snapshot.containerName || snapshot.containerId || containerFallback;
    try {
      runDocker(['exec', target, 'pg_isready', '-U', 'postgres', '-d', dbName], { timeout: 10000 });
      return { ready: true, detail: `pg_isready ${dbName} OK` };
    } catch (error) {
      return { ready: false, detail: error?.message || `pg_isready ${dbName} failed` };
    }
  };

  const stage1 = [
    {
      project: canonicalProject,
      service: 'catalog-db',
      label: 'Catalog DB',
      configuredImage: 'postgres:16-alpine',
      required: true,
      requiredMounts: ['/var/lib/postgresql/data'],
      recoveryCommand: 'npm run update',
      probe: makeDbProbe('greenplus-three-tier-catalog-db-1', 'greenplus_catalog'),
    },
    {
      project: canonicalProject,
      service: 'full-shared-db',
      label: 'Shared/Pro DB',
      configuredImage: 'postgres:17-alpine',
      required: true,
      requiredMounts: ['/var/lib/postgresql/data'],
      recoveryCommand: 'npm run update',
      probe: makeDbProbe('greenplus-three-tier-full-shared-db-1', 'greenplus_full_shared'),
    },
    {
      project: canonicalProject,
      service: 'full-enterprise-a-db',
      label: 'Enterprise A DB',
      configuredImage: 'postgres:17-alpine',
      required: true,
      requiredMounts: ['/var/lib/postgresql/data'],
      recoveryCommand: 'npm run update',
      probe: makeDbProbe('greenplus-three-tier-full-enterprise-a-db-1', 'greenplus_full_enterprise_a'),
    },
    {
      project: canonicalProject,
      service: 'full-enterprise-b-db',
      label: 'Enterprise B DB',
      configuredImage: 'postgres:17-alpine',
      required: true,
      requiredMounts: ['/var/lib/postgresql/data'],
      recoveryCommand: 'npm run update',
      probe: makeDbProbe('greenplus-three-tier-full-enterprise-b-db-1', 'greenplus_full_enterprise_b'),
    },
    ...(includeExtras
      ? [{
          project: servicesProject,
          service: 'storage',
          label: 'SeaweedFS Storage',
          configuredImage: 'chrislusf/seaweedfs:4.55',
          port: 8333,
          required: true,
          requiredMounts: ['/data', '/etc/greenplus/s3.json'],
          recoveryCommand: 'npm run update',
          probe: async ({ checkTcp }) => {
            const ok = await checkTcp(8333, '127.0.0.1', 2000);
            return { ready: ok, detail: ok ? 'S3 TCP :8333 listening' : 'S3 port :8333 unreachable' };
          },
        }]
      : []),
  ];

  const makeRestSpec = (service, label, dbDep) => ({
    project: canonicalProject,
    service,
    label,
    configuredImage: 'postgrest/postgrest:v12.2.8',
    required: true,
    dependsOn: [dbDep],
    recoveryCommand: 'npm run update',
    probe: async ({ snapshot }) => ({
      ready: snapshot.state === 'running' && snapshot.exitCode === 0,
      detail: snapshot.state === 'running' ? 'PostgREST process running' : `state=${snapshot.state}`,
    }),
  });

  const stage2 = [
    makeRestSpec('canonical-catalog-rest', 'Catalog REST', 'catalog-db'),
    makeRestSpec('canonical-shared-rest', 'Shared/Pro REST', 'full-shared-db'),
    makeRestSpec('canonical-enterprise-a-rest', 'Enterprise A REST', 'full-enterprise-a-db'),
    makeRestSpec('canonical-enterprise-b-rest', 'Enterprise B REST', 'full-enterprise-b-db'),
    makeRestSpec('canonical-identity-rest', 'Identity REST', 'full-shared-db'),
    ...(includeExtras
      ? [{
          project: servicesProject,
          service: 'storage-gateway',
          label: 'Storage Gateway',
          port: 8340,
          required: true,
          dependsOn: ['storage'],
          requiredMounts: ['/run/secrets/gp-storage-http.json'],
          recoveryCommand: 'npm run update',
          probe: async ({ fetcher }) => {
            try {
              const healthRes = await fetcher('http://127.0.0.1:8340/health', {
                signal: AbortSignal.timeout(3000),
              });
              if (!healthRes.ok) {
                return { ready: false, detail: `/health HTTP ${healthRes.status}` };
              }
              if (storageKey) {
                const readyRes = await fetcher('http://127.0.0.1:8340/ready', {
                  headers: { 'x-greenplus-storage-key': storageKey },
                  signal: AbortSignal.timeout(4000),
                });
                const payload = await readyRes.json().catch(() => null);
                const ok = readyRes.ok && payload?.status === 'ready';
                return {
                  ready: ok,
                  detail: ok ? 'Storage Gateway /ready OK' : `/ready HTTP ${readyRes.status}`,
                };
              }
              return { ready: true, detail: 'Storage Gateway /health OK' };
            } catch (error) {
              return { ready: false, detail: error?.message || 'Storage Gateway unreachable' };
            }
          },
        }]
      : []),
  ];

  const stage3 = [
    {
      project: canonicalProject,
      service: 'canonical-gateway',
      label: 'Canonical Gateway',
      port: 4200,
      required: true,
      dependsOn: [
        'canonical-catalog-rest',
        'canonical-shared-rest',
        'canonical-enterprise-a-rest',
        'canonical-enterprise-b-rest',
        'canonical-identity-rest',
      ],
      recoveryCommand: 'npm run update',
      probe: async ({ fetcher }) => {
        try {
          const healthRes = await fetcher('http://127.0.0.1:4200/health', {
            signal: AbortSignal.timeout(3000),
          });
          if (!healthRes.ok) {
            return { ready: false, detail: `/health HTTP ${healthRes.status}` };
          }
          if (gatewayKey) {
            const readyRes = await fetcher('http://127.0.0.1:4200/ready', {
              headers: { 'x-greenplus-canonical-key': gatewayKey },
              signal: AbortSignal.timeout(4000),
            });
            const payload = await readyRes.json().catch(() => null);
            const ok =
              readyRes.ok &&
              payload?.status === 'catalog-ready' &&
              Number(payload?.scopes) >= 5;
            return {
              ready: ok,
              detail: ok
                ? `Canonical Gateway ready (${payload.scopes} scopes)`
                : `/ready HTTP ${readyRes.status} (${payload?.status ?? 'unknown'})`,
            };
          }
          return { ready: true, detail: 'Canonical Gateway /health OK' };
        } catch (error) {
          return { ready: false, detail: error?.message || 'Canonical Gateway unreachable' };
        }
      },
    },
    ...(includeExtras
      ? [{
          project: servicesProject,
          service: 'db-admin',
          label: 'pgAdmin',
          configuredImage: 'dpage/pgadmin4:9.17',
          port: 5055,
          required: requireDbAdmin,
          optional: !requireDbAdmin,
          requiredMounts: ['/var/lib/pgadmin'],
          recoveryCommand: 'npm run update',
          probe: async ({ checkTcp }) => {
            const ok = await checkTcp(5055, '127.0.0.1', 2000);
            return { ready: ok, detail: ok ? 'pgAdmin :5055 listening' : 'pgAdmin :5055 not ready' };
          },
        }]
      : []),
    buildAiServiceSpec({
      aiEnv,
      aiConfigured,
      requireAI,
      strictAiSourceHash,
    }),
  ];

  return [stage1, stage2, stage3];
}

export function buildAiServiceSpec({
  aiEnv = {},
  aiConfigured = false,
  requireAI = false,
  strictAiSourceHash = false,
} = {}) {
  return {
    project: 'greenplus-services',
    service: 'ai-assist',
    label: 'AI Assist',
    configuredImage: 'greenplus/ai-assist:local',
    port: 8100,
    required: requireAI,
    optional: !requireAI,
    disabled: !aiConfigured,
    recoveryCommand: 'npm run docker:ai:update',
    validateConfig: meta => {
      if (!aiConfigured) return { compatible: true };
      const containerEnv = meta.Config?.Env ?? [];
      const labels = meta.Config?.Labels ?? {};
      const currentMap = new Map(
        containerEnv.map(entry => {
          const idx = entry.indexOf('=');
          return idx < 0 ? [entry, ''] : [entry.slice(0, idx), entry.slice(idx + 1)];
        }),
      );
      const envKeysMatch = [
        ['AI_SERVICE_KEY', 'GREENPLUS_AI_SERVICE_KEY'],
        ['AI_LLM_URL', 'AI_LLM_URL'],
        ['AI_LLM_KEY', 'AI_LLM_KEY'],
        ['AI_LLM_MODEL', 'AI_LLM_MODEL'],
      ].every(([cKey, cfgKey]) => (currentMap.get(cKey) ?? '') === (aiEnv[cfgKey] ?? ''));

      if (!envKeysMatch) {
        return {
          compatible: false,
          reason: 'AI container runtime environment/credentials changed since container creation.',
        };
      }

      const sourceMatches = aiRuntimeConfigurationMatches(containerEnv, labels, aiEnv);
      if (!sourceMatches && strictAiSourceHash) {
        return {
          compatible: false,
          reason: 'AI source/Dockerfile hash changed; explicit image update required.',
        };
      }
      return {
        compatible: true,
        sourceDrift: !sourceMatches,
        cacheNote: sourceMatches ? null : 'STALE_SOURCE (run npm run docker:ai:update to rebuild)',
      };
    },
    probe: async ({ fetcher }) => {
      try {
        const res = await fetcher('http://127.0.0.1:8100/health', {
          signal: AbortSignal.timeout(3000),
        });
        const payload = await res.json().catch(() => null);
        const ok = res.ok && (payload?.status === 'ok' || payload?.status === 'healthy' || payload?.service === 'ai-assist' || res.status === 200);
        return {
          ready: ok,
          detail: ok ? 'AI Assist /health 200 OK' : `AI Assist /health HTTP ${res.status}`,
        };
      } catch (error) {
        return { ready: false, detail: error?.message || 'AI Assist /health unreachable' };
      }
    },
  };
}

export function inspectComposeService(
  spec,
  { runDocker = defaultRunDocker, dependencyStatus = new Map() } = {},
) {
  const dependencies = spec.dependsOn ?? [];
  const blockedDeps = dependencies.filter(dep => {
    const depState = dependencyStatus.get(dep);
    return depState && !['HEALTHY', 'RUNNING', 'EXTERNAL'].includes(depState);
  });
  const dependencyState = dependencies.length === 0
    ? 'none'
    : blockedDeps.length
      ? `blocked (${blockedDeps.join(', ')})`
      : 'ready';

  const base = {
    project: spec.project,
    service: spec.service,
    label: spec.label ?? spec.service,
    port: spec.port ?? null,
    required: Boolean(spec.required),
    optional: Boolean(spec.optional),
    configuredImage: spec.configuredImage ?? null,
    dependencies,
    dependencyState,
    recoveryCommand: spec.recoveryCommand ?? 'npm run update',
    containerId: null,
    shortId: null,
    containerName: null,
    state: 'missing',
    rawStatus: 'missing',
    health: 'none',
    restartCount: 0,
    restartPolicy: 'none',
    imageName: null,
    imageId: null,
    ports: [],
    mounts: [],
    exitCode: null,
    error: null,
    startedAt: null,
    finishedAt: null,
    startupDurationMs: 0,
    cacheStatus: null,
    reason: null,
    rootCauseHint: null,
    logs: [],
    action: 'none',
  };

  if (spec.disabled) {
    return {
      ...base,
      state: 'disabled',
      rawStatus: 'disabled',
      status: 'DISABLED',
      cacheStatus: 'DISABLED',
      reason: 'Optional service disabled by configuration.',
    };
  }

  let rows;
  try {
    const psOut = runDocker(
      [
        'ps',
        '-a',
        '--filter',
        `label=com.docker.compose.project=${spec.project}`,
        '--filter',
        `label=com.docker.compose.service=${spec.service}`,
        '--format',
        '{{json .}}',
      ],
      { timeout: 15000 },
    );
    rows = parseJsonLines(psOut);
  } catch (error) {
    return {
      ...base,
      status: 'ERROR',
      error: error?.message || 'Could not query Docker containers',
      reason: error?.message || 'Docker ps failed',
      rootCauseHint: 'Ensure Docker Desktop daemon is running and responsive.',
    };
  }

  if (rows.length === 0) {
    return {
      ...base,
      status: 'MISSING',
      cacheStatus: 'MISSING',
      reason: `Container for ${spec.project}/${spec.service} does not exist.`,
      rootCauseHint: `No container matches compose labels project=${spec.project}, service=${spec.service}. Normal dev startup will not build or create containers.`,
    };
  }

  if (rows.length > 1) {
    const ids = rows.map(r => r.ID || r.Names).filter(Boolean);
    return {
      ...base,
      status: 'ERROR',
      errorCode: 'DUPLICATE_CONTAINERS',
      duplicateIds: ids,
      error: `Found ${rows.length} duplicate containers for ${spec.project}/${spec.service}: ${ids.join(', ')}`,
      reason: `Ambiguous duplicate containers (${ids.join(', ')}) found for ${spec.service}.`,
      rootCauseHint: `Inspect and remove stale duplicate container(s) manually or run ${base.recoveryCommand}.`,
    };
  }

  const row = rows[0];
  const ref = row.ID || row.Names;
  let inspected;
  try {
    const inspectOut = runDocker(['inspect', ref], { timeout: 15000 });
    const list = JSON.parse(inspectOut);
    inspected = Array.isArray(list) ? list[0] : list;
  } catch (error) {
    return {
      ...base,
      containerId: row.ID ?? null,
      shortId: row.ID ? String(row.ID).slice(0, 12) : null,
      containerName: row.Names ?? null,
      status: 'ERROR',
      error: error?.message || 'docker inspect failed',
      reason: `Failed to inspect container ${ref}.`,
    };
  }

  if (!inspected) {
    return {
      ...base,
      status: 'MISSING',
      cacheStatus: 'MISSING',
      reason: `Container ${ref} vanished before inspect.`,
    };
  }

  const stateObj = inspected.State ?? {};
  const configObj = inspected.Config ?? {};
  const hostObj = inspected.HostConfig ?? {};
  const lifecycleState = normalizeLifecycleState(stateObj);
  const health = normalizeHealth(stateObj);
  const imageName = configObj.Image ?? row.Image ?? null;
  const imageId = inspected.Image ?? null;
  const mounts = formatMounts(inspected.Mounts);

  const snapshot = {
    ...base,
    containerId: inspected.Id ?? row.ID ?? null,
    shortId: (inspected.Id ?? row.ID ?? '').slice(0, 12) || null,
    containerName: (inspected.Name ?? row.Names ?? '').replace(/^\//, '') || null,
    state: lifecycleState,
    rawStatus: stateObj.Status ?? lifecycleState,
    health,
    restartCount: Number(inspected.RestartCount ?? 0),
    restartPolicy: hostObj.RestartPolicy?.Name ?? 'no',
    imageName,
    imageId,
    ports: formatPorts(inspected.NetworkSettings?.Ports ?? {}),
    mounts,
    exitCode: stateObj.ExitCode ?? 0,
    error: stateObj.Error || null,
    startedAt: stateObj.StartedAt ?? null,
    finishedAt: stateObj.FinishedAt ?? null,
  };

  if (spec.configuredImage && imageName && normalizeImageName(imageName) !== normalizeImageName(spec.configuredImage)) {
    return {
      ...snapshot,
      status: 'NEEDS_UPDATE',
      cacheStatus: 'NEEDS_UPDATE',
      reason: `Image mismatch: container uses ${imageName}, expected ${spec.configuredImage}.`,
      rootCauseHint: `Run ${snapshot.recoveryCommand} to reconcile image configuration.`,
    };
  }

  if (Array.isArray(spec.requiredMounts) && spec.requiredMounts.length > 0) {
    const missingMount = spec.requiredMounts.find(
      dest => !mounts.some(m => m.destination === dest),
    );
    if (missingMount) {
      return {
        ...snapshot,
        status: 'NEEDS_UPDATE',
        cacheStatus: 'NEEDS_UPDATE',
        reason: `Expected mount ${missingMount} is missing from container ${snapshot.containerName || snapshot.shortId}.`,
        rootCauseHint: `Run ${snapshot.recoveryCommand} to restore configured mounts cleanly without deleting volumes.`,
      };
    }
  }

  if (typeof spec.validateConfig === 'function') {
    const check = spec.validateConfig(inspected);
    if (check && check.compatible === false) {
      return {
        ...snapshot,
        status: 'NEEDS_UPDATE',
        cacheStatus: 'NEEDS_UPDATE',
        reason: check.reason || 'Container configuration differs from expected settings.',
        rootCauseHint: `Run ${snapshot.recoveryCommand} to update ${spec.service}.`,
      };
    }
    if (check?.cacheNote) {
      snapshot.cacheStatus = check.cacheNote;
      snapshot.sourceDrift = Boolean(check.sourceDrift);
    }
  }

  if (lifecycleState === 'dead') {
    return {
      ...snapshot,
      status: 'ERROR',
      reason: `Container ${snapshot.containerName || snapshot.shortId} is dead (exit ${snapshot.exitCode}).`,
      rootCauseHint: `Inspect logs and run ${snapshot.recoveryCommand} if container cannot start.`,
    };
  }

  if (lifecycleState === 'paused') {
    return {
      ...snapshot,
      status: 'ERROR',
      reason: `Container ${snapshot.containerName || snapshot.shortId} is paused in Docker Desktop.`,
      rootCauseHint: 'Unpause Docker Desktop / container before retrying.',
    };
  }

  if (lifecycleState === 'stopped') {
    return { ...snapshot, status: 'STOPPED' };
  }

  if (health === 'unhealthy') {
    return {
      ...snapshot,
      status: 'UNHEALTHY',
      reason: `Container ${snapshot.containerName || snapshot.shortId} is running but unhealthy.`,
    };
  }

  if (health === 'starting' || lifecycleState === 'restarting') {
    return { ...snapshot, status: 'STARTING' };
  }

  return {
    ...snapshot,
    status: health === 'healthy' ? 'HEALTHY' : 'RUNNING',
  };
}

export function collectContainerDiagnostics(snapshot, { runDocker = defaultRunDocker, tailLines = 30 } = {}) {
  const ref = snapshot.containerId || snapshot.containerName;
  let logs = [];
  if (ref) {
    try {
      const out = runDocker(['logs', '--tail', String(tailLines), ref], { timeout: 10000 });
      logs = redactText(out).split(/\r?\n/).filter(Boolean).slice(-tailLines);
    } catch {
      logs = [];
    }
  }

  let rootCauseHint = snapshot.rootCauseHint;
  if (!rootCauseHint) {
    if (snapshot.exitCode === 137) {
      rootCauseHint = 'Exit code 137 (SIGKILL/OOM or abrupt host shutdown). Check memory usage or container logs.';
    } else if (snapshot.exitCode && snapshot.exitCode !== 0) {
      rootCauseHint = `Process exited with code ${snapshot.exitCode}. Inspect recent container logs or run ${snapshot.recoveryCommand}.`;
    } else if (snapshot.health === 'unhealthy') {
      rootCauseHint = `Docker healthcheck failed for ${snapshot.service}. Check upstream dependencies (${snapshot.dependencyState}) and logs.`;
    } else {
      rootCauseHint = snapshot.reason || `Service ${snapshot.service} did not pass readiness probe. Run ${snapshot.recoveryCommand} if configuration changed.`;
    }
  }

  return {
    ...snapshot,
    logs,
    rootCauseHint,
    lastError: snapshot.error || snapshot.reason || rootCauseHint,
  };
}

export async function resumeServicePlan(
  stages,
  {
    runDocker = defaultRunDocker,
    fetcher = fetch,
    checkTcp = defaultCheckTcp,
    waitMs = 90000,
    optionalWaitMs = 20000,
    delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms)),
    onEvent = () => {},
  } = {},
) {
  const snapshots = new Map();
  const dependencyStatus = new Map();
  const blockingPrecheck = [];

  for (const stage of stages) {
    for (const spec of stage) {
      const initial = inspectComposeService(spec, { runDocker, dependencyStatus });
      snapshots.set(spec.service, initial);
      dependencyStatus.set(spec.service, initial.status);

      if (spec.required && ['MISSING', 'NEEDS_UPDATE', 'ERROR'].includes(initial.status)) {
        blockingPrecheck.push(initial);
      }
    }
  }

  if (blockingPrecheck.length > 0) {
    const first = blockingPrecheck[0];
    const detailed = first.containerId ? collectContainerDiagnostics(first, { runDocker }) : first;
    const summary = blockingPrecheck
      .map(item => `${item.service}: ${item.status} (${item.reason}) -> ${item.recoveryCommand}`)
      .join('; ');
    const err = new Error(`Docker preflight check failed without auto-building: ${summary}`);
    err.diagnostics = detailed;
    err.snapshots = Object.fromEntries(snapshots);
    throw err;
  }

  for (const stage of stages) {
    for (const spec of stage) {
      const startedAt = Date.now();
      let snap = inspectComposeService(spec, { runDocker, dependencyStatus });

      if (snap.status === 'DISABLED' || snap.status === 'MISSING' || snap.status === 'NEEDS_UPDATE' || snap.status === 'ERROR') {
        snap.startupDurationMs = Date.now() - startedAt;
        snapshots.set(spec.service, snap);
        dependencyStatus.set(spec.service, snap.status);
        onEvent(snap);
        continue;
      }

      if (snap.status === 'STOPPED') {
        onEvent({ ...snap, status: 'STARTING', action: 'resuming' });
        try {
          runDocker(['start', snap.containerId || snap.containerName], { timeout: 60000 });
          snap = inspectComposeService(spec, { runDocker, dependencyStatus });
          snap.action = 'resumed';
          if (!snap.cacheStatus) snap.cacheStatus = 'CONTAINER_RESUMED';
        } catch (error) {
          const failed = collectContainerDiagnostics(
            {
              ...snap,
              status: 'ERROR',
              error: error?.message || 'docker start failed',
              reason: `Failed to start existing container ${snap.containerName || snap.shortId}`,
            },
            { runDocker },
          );
          failed.startupDurationMs = Date.now() - startedAt;
          snapshots.set(spec.service, failed);
          dependencyStatus.set(spec.service, failed.status);
          if (spec.required) {
            const err = new Error(`Service ${spec.service} failed to start: ${failed.lastError}`);
            err.diagnostics = failed;
            err.snapshots = Object.fromEntries(snapshots);
            throw err;
          }
          onEvent(failed);
          continue;
        }
      } else {
        snap.action = 'reused';
        if (!snap.cacheStatus) snap.cacheStatus = 'CONTAINER_REUSED';
      }

      const stageDeadline = Date.now() + (spec.optional ? optionalWaitMs : waitMs);
      let readyResult = { ready: false, detail: 'Waiting for readiness...' };

      for (;;) {
        const current = inspectComposeService(spec, { runDocker, dependencyStatus });
        current.action = snap.action;
        if (snap.cacheStatus && !current.cacheStatus) current.cacheStatus = snap.cacheStatus;

        if (current.status === 'UNHEALTHY' || current.status === 'ERROR' || current.status === 'STOPPED') {
          const failed = collectContainerDiagnostics(
            {
              ...current,
              status: current.status === 'STOPPED' ? 'ERROR' : current.status,
              reason:
                current.reason ||
                `Container ${current.service} entered ${current.rawStatus} (exit=${current.exitCode})`,
            },
            { runDocker },
          );
          failed.startupDurationMs = Date.now() - startedAt;
          snapshots.set(spec.service, failed);
          dependencyStatus.set(spec.service, failed.status);
          if (spec.required) {
            const err = new Error(
              `Service ${failed.service} [${failed.shortId ?? 'no-id'}] ${failed.status} (exit=${failed.exitCode}): ${failed.rootCauseHint} Recovery: ${failed.recoveryCommand}`,
            );
            err.diagnostics = failed;
            err.snapshots = Object.fromEntries(snapshots);
            throw err;
          }
          snap = failed;
          break;
        }

        const containerHealthy =
          current.state === 'running' &&
          (current.health === 'none' || current.health === 'healthy');

        if (containerHealthy) {
          if (typeof spec.probe === 'function') {
            readyResult = await spec.probe({
              snapshot: current,
              runDocker,
              fetcher,
              checkTcp,
            });
          } else {
            readyResult = { ready: true, detail: 'Running' };
          }

          if (readyResult.ready) {
            current.status = current.health === 'healthy' ? 'HEALTHY' : 'RUNNING';
            current.readyDetail = readyResult.detail;
            current.startupDurationMs = Date.now() - startedAt;
            snap = current;
            break;
          }
        } else {
          readyResult = {
            ready: false,
            detail: `state=${current.state}, health=${current.health}`,
          };
        }

        if (Date.now() >= stageDeadline) {
          const timedOut = collectContainerDiagnostics(
            {
              ...current,
              status: current.health === 'unhealthy' ? 'UNHEALTHY' : 'ERROR',
              reason: `Timed out waiting for readiness (${readyResult.detail})`,
            },
            { runDocker },
          );
          timedOut.startupDurationMs = Date.now() - startedAt;
          snapshots.set(spec.service, timedOut);
          dependencyStatus.set(spec.service, timedOut.status);
          if (spec.required) {
            const err = new Error(
              `Service ${timedOut.service} [${timedOut.shortId ?? 'no-id'}] not ready: ${timedOut.reason}. ${timedOut.rootCauseHint}`,
            );
            err.diagnostics = timedOut;
            err.snapshots = Object.fromEntries(snapshots);
            throw err;
          }
          snap = timedOut;
          break;
        }

        await delay(750);
      }

      snapshots.set(spec.service, snap);
      dependencyStatus.set(spec.service, snap.status);
      onEvent(snap);
    }
  }

  return {
    snapshots: Object.fromEntries(snapshots),
    list: [...snapshots.values()],
  };
}

export function resumeActiveDynamicTenants({
  runDocker = defaultRunDocker,
  catalogContainer = 'greenplus-three-tier-catalog-db-1',
} = {}) {
  const resumed = [];
  const reused = [];
  let rawTenants = '';
  try {
    rawTenants = runDocker(
      [
        'exec',
        catalogContainer,
        'psql',
        '-X',
        '-qAt',
        '-F',
        '|',
        '-U',
        'postgres',
        '-d',
        'greenplus_catalog',
        '-c',
        "SELECT COALESCE(db_container_name,'') || '|' || COALESCE(rest_container_name,'') FROM canonical_catalog.tenant_registry WHERE status = 'ACTIVE'",
      ],
      { timeout: 10000 },
    );
  } catch {
    return { resumed, reused, checked: false };
  }

  const names = new Set();
  for (const line of String(rawTenants ?? '').split(/\r?\n/)) {
    for (const part of line.split('|')) {
      const trimmed = part.trim();
      if (/^gp-canonical-(db|rest)-(pro|enterprise)-[0-9a-f]{32}$/.test(trimmed)) {
        names.add(trimmed);
      }
    }
  }

  const ordered = [...names].sort((a, b) => {
    const aIsDb = a.includes('-db-') ? 0 : 1;
    const bIsDb = b.includes('-db-') ? 0 : 1;
    return aIsDb - bIsDb || a.localeCompare(b);
  });

  for (const name of ordered) {
    try {
      const metaRaw = runDocker(['inspect', name], { timeout: 10000 });
      const meta = JSON.parse(metaRaw)?.[0];
      if (!meta) continue;
      if (meta.State?.Running) {
        reused.push(name);
      } else if (!meta.State?.Paused && !meta.State?.Dead) {
        runDocker(['start', name], { timeout: 30000 });
        resumed.push(name);
      }
    } catch {
      // Dynamic container might be missing on a fresh volume; leave warning non-blocking here.
    }
  }

  return { resumed, reused, checked: true };
}

export function loadGatewayKeyFromEnvFile(root) {
  const file = resolve(root, 'docker/three-tier/.env');
  if (!existsSync(file)) return '';
  try {
    return parseEnv(readFileSync(file, 'utf8')).CANONICAL_GATEWAY_KEY ?? '';
  } catch {
    return '';
  }
}
