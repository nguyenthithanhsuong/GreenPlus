/**
 * Manage Docker build, update, and readiness checks for the three Next.js web containers
 * (`web-admin`, `web-client`, `web-shipper`) defined in `docker-compose.yml`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rootEnv, assertLocalDocker } from './local-core.mjs';

const root = resolve(import.meta.dirname, '..');

export const WEB_CONTAINERS = Object.freeze({
  admin: { service: 'web-admin', port: 3100 },
  client: { service: 'web-client', port: 3102 },
  shipper: { service: 'web-shipper', port: 3101 },
});

/** Resolve a target key (`admin|client|shipper|all`) into allowlisted service entries. */
export function resolveWebTargets(target = 'all') {
  if (target === 'all') return Object.entries(WEB_CONTAINERS).map(([key, cfg]) => ({ key, ...cfg }));
  if (Object.hasOwn(WEB_CONTAINERS, target)) return [{ key: target, ...WEB_CONTAINERS[target] }];
  throw new Error(`Invalid target "${target}". Use admin, client, shipper, or all.`);
}

/** Build Compose CLI arguments with existing root `.env` / `.env.local` files. */
export function buildComposeArgs({ projectRoot = root, exists = existsSync } = {}) {
  const args = ['compose'];
  for (const envFile of ['.env', '.env.local']) {
    const full = resolve(projectRoot, envFile);
    if (exists(full)) args.push('--env-file', envFile);
  }
  args.push('-f', 'docker-compose.yml');
  return args;
}

/** Prepare process environment for Compose interpolation; supply a build-only dummy service key when building. */
export function composeWebEnv(action, baseEnv = rootEnv()) {
  const env = { ...baseEnv };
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
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

/** Check Compose config, Docker container state, and HTTP `/api/health` + `/api/ready`. */
export async function checkContainers(targets, composeArgs, env, { configOnly = false } = {}) {
  runDocker([...composeArgs, 'config', '-q'], { env, capture: true, timeout: 30000 });
  console.log('PASS docker-compose.yml config valid.');
  if (configOnly) return;

  assertLocalDocker();
  const services = targets.map(t => t.service);
  const psOutput = runDocker([...composeArgs, 'ps', '--all', '--format', 'json', ...services], {
    env,
    capture: true,
    timeout: 30000,
  });
  const rows = parseComposePs(psOutput);
  const failures = [];

  for (const target of targets) {
    const row = rows.find(r => r.Service === target.service);
    if (!row) {
      failures.push(`${target.service}: container not created (run npm run docker:update:${targets.length === 1 ? target.key : 'web'}${targets.length === 1 ? target.key : 'web'})`);
      continue;
    }
    if (row.State !== 'running') {
      failures.push(`${target.service}: state=${row.State} (run npm run docker:update:${targets.length === 1 ? target.key : 'web'}${targets.length === 1 ? target.key : 'web'})`);
      continue;
    }
    const health = await probeEndpoint(target.port, '/api/health').catch(e => ({ ok: false, status: 0, error: e.message }));
    if (!health.ok) {
      failures.push(`${target.service}: /api/health failed (HTTP ${health.status || 'unreachable'})`);
      continue;
    }
    const ready = await probeEndpoint(target.port, '/api/ready').catch(e => ({ ok: false, status: 0, error: e.message }));
    if (!ready.ok || ready.body?.service !== target.service) {
      failures.push(`${target.service}: /api/ready failed (HTTP ${ready.status || 'unreachable'})`);
      continue;
    }
    console.log(`PASS ${target.service} (127.0.0.1:${target.port}): running, /api/health OK, /api/ready=${ready.body?.status ?? 'ok'}`);
  }

  if (failures.length) {
    throw new Error(`Docker web check failed:\n - ${failures.join('\n - ')}`);
  }
}

async function main() {
  const [action = 'help', target = 'all', ...rest] = process.argv.slice(2);
  if (!['check', 'build', 'update'].includes(action)) {
    console.log('Usage: node scripts/docker-web.mjs <check|build|update> [admin|client|shipper|all] [--no-cache] [--config-only]');
    if (action !== 'help') process.exitCode = 2;
    return;
  }

  const allowedFlags = new Set(['--no-cache', '--config-only']);
  for (const flag of rest) {
    if (!allowedFlags.has(flag)) throw new Error(`Unsupported flag: ${flag}`);
  }

  const targets = resolveWebTargets(target);
  const services = targets.map(t => t.service);
  const composeArgs = buildComposeArgs();
  const configOnly = rest.includes('--config-only');
  const env = composeWebEnv(configOnly ? 'config' : action);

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
