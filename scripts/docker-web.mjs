/**
 * Manage Docker build, update, and readiness checks for the four Next.js web containers
 * (`web-admin`, `web-manager`, `web-client`, `web-shipper`) defined in `docker-compose.yml`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { rootEnv, assertLocalDocker } from './local-core.mjs';
import { assertApplicationBackend, selectBackend } from '../packages/supabase-shared/src/backend-provider.mjs';

const root = resolve(import.meta.dirname, '..');

export const WEB_CONTAINERS = Object.freeze({
  admin: { service: 'web-admin', port: 3100 },
  manager: { service: 'web-manager', port: 3101 },
  shipper: { service: 'web-shipper', port: 3102 },
  client: { service: 'web-client', port: 3103 },
});

/** Resolve a target key (`admin|manager|shipper|client|all`) into allowlisted service entries. */
export function resolveWebTargets(target = 'all') {
  if (target === 'all') return Object.entries(WEB_CONTAINERS).map(([key, cfg]) => ({ key, ...cfg }));
  if (Object.hasOwn(WEB_CONTAINERS, target)) return [{ key: target, ...WEB_CONTAINERS[target] }];
  throw new Error(`Invalid target "${target}". Use admin, manager, shipper, client, or all.`);
}

/** Build Compose CLI arguments with existing root `.env` / `.env.local` files. */
export function buildComposeArgs({ projectRoot = root, exists = existsSync, provider = 'supabase-online' } = {}) {
  const args = ['compose'];
  for (const envFile of ['.env', '.env.local']) {
    const full = resolve(projectRoot, envFile);
    if (exists(full)) args.push('--env-file', envFile);
  }
  args.push('-f', 'docker-compose.yml');
  if (provider === 'docker-multitenant') args.push('-f', 'docker-compose.canonical-web.yml');
  return args;
}

/** Prepare process environment for Compose interpolation; supply a build-only dummy service key when building. */
export function composeWebEnv(action, baseEnv = rootEnv()) {
  const env = { ...baseEnv };
  const provider = selectBackend(env);
  env.GREENPLUS_DOCKER = String(provider === 'docker-multitenant');
  if (action === 'build' || action === 'config') {
    if (!env.NEXT_PUBLIC_SUPABASE_URL) env.NEXT_PUBLIC_SUPABASE_URL = 'https://ci-placeholder.supabase.co';
    if (!env.NEXT_PUBLIC_SUPABASE_ANON_KEY) env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'ci-placeholder-anon-key';
    if (!env.SUPABASE_SERVICE_ROLE_KEY) env.SUPABASE_SERVICE_ROLE_KEY = 'ci-build-only-not-a-real-key';
  }
  return env;
}

function runDocker(args, { env = process.env, capture = false, timeout = 1800000 } = {}) {
  const r = spawnSync('docker', args, {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    timeout,
    windowsHide: true,
  });
  if (r.error) {
    throw new Error(r.error.code === 'ETIMEDOUT' ? 'Docker command timed out.' : `Cannot run Docker: ${r.error.message}`);
  }
  if (r.status !== 0) {
    const detail = capture ? (r.stderr || r.stdout || '').trim() : '';
    throw new Error(`docker ${args.join(' ')} failed (exit ${r.status})${detail ? `: ${detail}` : ''}`);
  }
  return r.stdout ?? '';
}

function parseComposePs(output) {
  const text = output.trim();
  if (!text) return [];
  if (text.startsWith('[')) return JSON.parse(text);
  return text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

async function probeEndpoint(port, path) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(path === '/api/health' ? 5000 : 10000),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

const retryable = status => status === 0 || status === 408 || status === 429 || status >= 500;

/** Every successful check requires current, correctly identified liveness AND readiness.
 * Retrying a transient failure does not turn an unavailable dependency into a PASS. */
export async function probePortal(target, { probe = probeEndpoint, sleep = delay, attempts = 3, provider } = {}) {
  const endpoints = [['/api/health', 'ok'], ['/api/ready', 'ready']];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let failure;
    for (const [path, expectedStatus] of endpoints) {
      const result = await probe(target.port, path).catch(() => ({ ok: false, status: 0 }));
      if (result.ok && result.body?.service === target.service && result.body?.status === expectedStatus) {
        if (path === '/api/ready' && provider && result.body?.provider !== provider) {
          return { ok: false, attempts: attempt, path, reason: 'unexpected or missing readiness provider' };
        }
        continue;
      }
      if (result.ok) {
        return { ok: false, attempts: attempt, path, reason: 'unexpected service or response status (verify port mapping)' };
      }
      failure = { ok: false, attempts: attempt, path, reason: `HTTP ${result.status || 'unreachable'}` };
      if (!retryable(result.status)) return failure;
      break;
    }
    if (!failure) return { ok: true, attempts: attempt };
    if (attempt === attempts) return failure;
    await sleep(attempt * 1000);
  }
  throw new Error('Invalid probe retry count');
}

// Read-only check from inside the existing container. Do not dump env, logs,
// response bodies, credentials, URLs or exception details into the console.
const runtimeDiagnostic = `
(async () => {
  const env = process.env;
  const port = Number(env.PORT);
  const out = {
    supabaseUrlConfigured: Boolean(env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL),
    serviceKeyConfigured: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
    canonicalSelected: (env.GREENPLUS_DOCKER || env.GreenPlus_Docker) === 'true',
    canonicalKeyConfigured: Boolean(env.GREENPLUS_CANONICAL_GATEWAY_KEY || env.CANONICAL_GATEWAY_KEY),
    identityKeyConfigured: Boolean(env.GREENPLUS_CANONICAL_IDENTITY_KEY || env.CANONICAL_IDENTITY_KEY)
  };
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/api/ready', {
      redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    out.localReady = r.status;
    await r.body?.cancel();
  } catch { out.localReady = 0; }
  console.log(JSON.stringify(out));
})().catch(() => process.exitCode = 1);
`;

function diagnoseRuntime(target, composeArgs, env, run) {
  try {
    const raw = run([...composeArgs, 'exec', '-T', target.service, 'node', '-e', runtimeDiagnostic],
      { env, capture: true, timeout: 15000 });
    const data = JSON.parse(raw.trim());
    const fields = ['supabaseUrlConfigured', 'serviceKeyConfigured', 'canonicalSelected',
      'canonicalKeyConfigured', 'identityKeyConfigured'];
    const safe = fields.map(key => `${key}=${data[key] === true ? 'yes' : data[key] === false ? 'no' : 'unknown'}`);
    const status = Number.isInteger(data.localReady) && data.localReady >= 100 && data.localReady <= 599
      ? data.localReady : 'unreachable';
    return `inside-container /api/ready=${status}; ${safe.join(', ')}`;
  } catch {
    return 'inside-container diagnostic unavailable';
  }
}

/** Check Compose config, Docker container state, and HTTP /api/health + /api/ready. */
export async function checkContainers(targets, composeArgs, env, {
  configOnly = false, run = runDocker, assertDocker = assertLocalDocker, probe = probePortal,
} = {}) {
  run([...composeArgs, 'config', '-q'], { env, capture: true, timeout: 30000 });
  console.log('PASS docker-compose.yml config valid.');
  if (configOnly) return;

  assertDocker();
  const services = targets.map(t => t.service);
  const psOutput = run([...composeArgs, 'ps', '--all', '--format', 'json', ...services], {
    env, capture: true, timeout: 30000,
  });
  const rows = parseComposePs(psOutput);
  const provider = selectBackend(env);

  // Independent probes run together: a slow Admin cannot delay all other portals.
  const results = await Promise.all(targets.map(async target => {
    const matches = rows.filter(r => r.Service === target.service);
    if (matches.length !== 1) {
      return { target, failure: matches.length ? 'ambiguous containers (inspect Compose project)' :
        `container not created (run npm run docker:update:${targets.length === 1 ? target.key : 'web'})` };
    }
    const row = matches[0];
    if (row.State !== 'running') {
      return { target, failure: `state=${row.State}; existing container is not running` };
    }
    const result = await probe(target, { provider });
    if (!result.ok) {
      return { target, failure: `${result.path} failed (${result.reason}) after ${result.attempts} attempt(s)`,
        diagnose: result.path === '/api/ready' };
    }
    if (row.Health && row.Health !== 'healthy') {
      return { target, failure: `Docker health=${row.Health}; HTTP probes passed but Docker health is not healthy` };
    }
    return { target, result };
  }));
  const failures = [];
  for (const { target, failure, diagnose, result } of results) {
    if (failure) {
      failures.push(`${target.service}: ${failure}`);
      if (diagnose) {
        failures.push(`${target.service}: ${diagnoseRuntime(target, composeArgs, env, run)}`);
      }
      continue;
    }
    console.log(`PASS ${target.service} (127.0.0.1:${target.port}): running, /api/health OK, /api/ready=ready${result.attempts > 1 ? ` (recovered after ${result.attempts} attempts)` : ''}`);
  }
  if (failures.length) {
    throw new Error(`Docker web check failed:\n - ${failures.join('\n - ')}\nNo containers restarted or rebuilt by check. Investigate dependency or configuration before rebuilding.`);
  }
}

async function main() {
  const [action = 'help', target = 'all', ...rest] = process.argv.slice(2);
  if (!['check', 'build', 'update'].includes(action)) {
    console.log('Usage: node scripts/docker-web.mjs <check|build|update> [admin|manager|shipper|client|all] [--no-cache] [--config-only]');
    if (action !== 'help') process.exitCode = 2;
    return;
  }

  const allowedFlags = new Set(['--no-cache', '--config-only']);
  for (const flag of rest) {
    if (!allowedFlags.has(flag)) throw new Error(`Unsupported flag: ${flag}`);
  }

  const targets = resolveWebTargets(target);
  const services = targets.map(t => t.service);
  const configOnly = rest.includes('--config-only');
  const env = composeWebEnv(configOnly ? 'config' : action);
  const provider = selectBackend(env);
  const composeArgs = buildComposeArgs({ provider });
  if (action === 'update' && provider === 'docker-multitenant') {
    assertApplicationBackend({
      ...env,
      GREENPLUS_DOCKER_CONTAINER: 'true',
      GREENPLUS_CANONICAL_GATEWAY_URL: 'http://canonical-gateway:4200',
    });
  }

  if (action === 'check') {
    await checkContainers(targets, composeArgs, env, { configOnly });
    return;
  }

  assertLocalDocker();
  runDocker([...composeArgs, 'config', '-q'], { env, capture: true, timeout: 30000 });

  if (action === 'build') {
    const buildFlags = rest.includes('--no-cache') ? ['--no-cache'] : [];
    runDocker([...composeArgs, 'build', ...buildFlags, ...services], { env });
    console.log(`PASS built Docker image(s): ${services.join(', ')}`);
    return;
  }

  // action === 'update': rebuild and recreate the selected container(s) cleanly.
  const buildFlags = rest.includes('--no-cache') ? ['--no-cache'] : [];
  if (buildFlags.length) {
    runDocker([...composeArgs, 'build', ...buildFlags, ...services], { env });
  }
  runDocker([...composeArgs, 'up', '-d', '--build', '--wait', '--wait-timeout', '240', ...services], { env });
  await checkContainers(targets, composeArgs, env);
  console.log(`PASS updated Docker container(s): ${services.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error(`[GreenPlus docker-web] ${err.message}`);
    process.exitCode = 1;
  });
}
