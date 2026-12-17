/**
 * Authenticated local canonical tenant provisioning orchestrator (127.0.0.1:4210).
 * Accepts ONLY { storeId, tier: 'pro' | 'enterprise', idempotencyKey } from an
 * authenticated Platform Admin session verified against canonical gateway :4200.
 * Never exposes Docker socket or arbitrary container/SQL execution.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rootEnv } from './local-core.mjs';

const root = resolve(import.meta.dirname, '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const inflight = new Map();

function eqHex(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

async function readBody(req, max = 16384) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Error('Payload too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function runDynamic(args, env) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      process.execPath,
      [resolve(root, 'scripts/three-tier-canonical-dynamic.mjs'), ...args],
      { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', d => { out += d.toString('utf8'); });
    child.stderr.on('data', d => { err += d.toString('utf8'); });
    child.on('error', rejectPromise);
    child.on('close', code => {
      if (code === 0) resolvePromise(out.trim());
      else rejectPromise(Error((err || out || `Exit ${code}`).slice(0, 300)));
    });
  });
}

async function verifyPlatformAdmin(gatewayBase, identityKey, session) {
  const resp = await fetch(`${gatewayBase}/v1/control/tenants`, {
    method: 'GET',
    headers: {
      'x-greenplus-identity-key': identityKey,
      'x-greenplus-session': session,
    },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) return null;
  const payload = await resp.json().catch(() => null);
  return payload?.isPlatformAdmin === true ? payload : null;
}

export function createProvisionServer({
  identityKey,
  gatewayBase = 'http://127.0.0.1:4200',
  childEnv = process.env,
} = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { status: 'live', service: 'canonical-provision-orchestrator' });
      }
      if (req.method !== 'POST' || url.pathname !== '/v1/provision') {
        return json(res, 404, { error: 'Not found' });
      }
      if (!eqHex(req.headers['x-greenplus-identity-key'], identityKey)) {
        return json(res, 401, { error: 'Unauthorized' });
      }
      const session = req.headers['x-greenplus-session'];
      if (typeof session !== 'string' || !/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(session)) {
        return json(res, 403, { error: 'Session denied' });
      }
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'Invalid JSON payload' });
      }
      const storeId = typeof body?.storeId === 'string' ? body.storeId.trim().toLowerCase() : '';
      const tier = typeof body?.tier === 'string' ? body.tier.trim().toLowerCase() : '';
      if (!UUID.test(storeId) || !['pro', 'enterprise'].includes(tier)) {
        return json(res, 400, { error: 'Valid storeId and tier (pro|enterprise) required' });
      }
      const authorized = await verifyPlatformAdmin(gatewayBase, identityKey, session);
      if (!authorized) {
        return json(res, 403, { error: 'Platform admin required' });
      }

      // Check existing registry entry to prevent conflicting tier changes or duplicate runs
      const existing = Array.isArray(authorized.items)
        ? authorized.items.find(item => item.storeId === storeId)
        : null;
      if (existing && existing.tier !== tier) {
        return json(res, 409, {
          error: `Store already bound to tier ${existing.tier}; tier migration is not permitted here`,
        });
      }
      if (existing && existing.registryStatus === 'ACTIVE' && existing.projectionSynced) {
        return json(res, 200, {
          ok: true,
          storeId,
          tier,
          slot: existing.slot,
          status: 'ACTIVE',
          alreadyActive: true,
        });
      }

      let task = inflight.get(storeId);
      if (!task) {
        task = (async () => {
          const cleanEnv = { ...childEnv };
          delete cleanEnv.VERCEL;
          delete cleanEnv.CI;
          if (!existing) {
            await runDynamic(['provision', `--store=${storeId}`, `--tier=${tier}`, '--apply'], cleanEnv);
          } else {
            // Ensure containers are running if previously provisioned/suspended
            await runDynamic(['check', `--store=${storeId}`, `--tier=${tier}`], cleanEnv).catch(async () => {
              await runDynamic(['resume', `--store=${storeId}`, `--tier=${tier}`, '--apply'], cleanEnv);
            });
          }
          const syncResp = await fetch(`${gatewayBase}/v1/control/sync`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-greenplus-identity-key': identityKey,
              'x-greenplus-session': session,
            },
            body: JSON.stringify({ storeId }),
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
          });
          if (!syncResp.ok) {
            throw Error(`Control sync failed with HTTP ${syncResp.status}`);
          }
          await runDynamic(['activate', `--store=${storeId}`, `--tier=${tier}`, '--apply'], cleanEnv);
          const hex = storeId.replaceAll('-', '');
          const slot = `${tier}_${hex}`;
          return {
            ok: true,
            storeId,
            tier,
            slot,
            status: 'ACTIVE',
            schemaLabel: tier === 'pro' ? slot : 'public',
            databaseLabel: tier === 'pro' ? 'greenplus_full_shared' : slot,
          };
        })().finally(() => {
          inflight.delete(storeId);
        });
        inflight.set(storeId, task);
      }
      const result = await task;
      return json(res, 200, result);
    } catch (error) {
      return json(res, 503, {
        error: error instanceof Error ? error.message : 'Provisioning failed',
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const env = { ...rootEnv(), ...process.env };
  const identityKey = env.GREENPLUS_CANONICAL_IDENTITY_KEY || env.CANONICAL_IDENTITY_KEY;
  if (!/^[a-f0-9]{64}$/.test(identityKey ?? '')) {
    console.error('Missing GREENPLUS_CANONICAL_IDENTITY_KEY');
    process.exit(1);
  }
  const port = Number(env.GREENPLUS_PROVISIONER_PORT || 4210);
  const server = createProvisionServer({ identityKey, childEnv: env });
  server.listen(port, '127.0.0.1', () => {
    console.log(`[GreenPlus] Canonical provision orchestrator listening on http://127.0.0.1:${port}`);
  });
}
