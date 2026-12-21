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
import { createControlOperator } from './control-plane-operator.mjs';
import { canonicalInfrastructure } from './canonical-infrastructure.mjs';

const root = resolve(import.meta.dirname, '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
      { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], signal: AbortSignal.timeout(180_000) },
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
  if (payload?.isPlatformAdmin !== true) return null;
  if (!Array.isArray(payload.items)) throw Error('Tenant registry unavailable');
  return payload;
}

export function createProvisionServer({
  identityKey,
  gatewayBase = 'http://127.0.0.1:4200',
  childEnv = process.env,
} = {}) {
  const inflight = new Map();
  const controlOperator = createControlOperator({identityKey,env:childEnv});
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/v1/operator/inventory' || url.pathname === '/v1/operator/action') return controlOperator(req,res,url);
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { status: 'live', service: 'canonical-provision-orchestrator' });
      }
      const inspect = req.method === 'GET' && url.pathname === '/v1/infrastructure' && !url.search;
      if (!inspect && (req.method !== 'POST' || url.pathname !== '/v1/provision')) {
        return json(res, 404, { error: 'Not found' });
      }
      if (!eqHex(req.headers['x-greenplus-identity-key'], identityKey)) {
        return json(res, 401, { error: 'Unauthorized' });
      }
      const session = req.headers['x-greenplus-session'];
      if (typeof session !== 'string' || !/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(session)) {
        return json(res, 403, { error: 'Session denied' });
      }
      if (inspect) {
        const authorized = await verifyPlatformAdmin(gatewayBase, identityKey, session);
        if (!authorized) return json(res, 403, { error: 'Platform admin required' });
        const services = await canonicalInfrastructure(authorized.items);
        return json(res, 200, { services, checkedAt: new Date().toISOString() });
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
      const existing = authorized.items.find(item => item.storeId === storeId);
      if (existing && existing.tier !== tier) {
        return json(res, 409, {
          error: `Store already bound to tier ${existing.tier}; tier migration is not permitted here`,
        });
      }
      if (existing && !['PROVISIONED', 'ACTIVE'].includes(existing.registryStatus)) {
        return json(res, 409, { error: 'Tenant requires an explicit lifecycle action' });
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

      let pending = inflight.get(storeId);
      if (pending && pending.tier !== tier) {
        return json(res, 409, { error: 'Provisioning is in progress for another tier' });
      }
      if (!pending) {
        const task = (async () => {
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
          await runDynamic(['activate-provisioned', `--store=${storeId}`, `--tier=${tier}`, '--apply'], cleanEnv);
          const verified = await verifyPlatformAdmin(gatewayBase, identityKey, session);
          const registered = verified?.items?.find(item => item.storeId === storeId);
          if (registered?.tier !== tier || registered.registryStatus !== 'ACTIVE' || !registered.projectionSynced)
            throw Error('Provisioning readback did not confirm the active tenant');
          return {
            ok: true,
            storeId,
            tier,
            slot: registered.slot,
            status: 'ACTIVE',
            schemaLabel: registered.schema,
            databaseLabel: registered.databaseKey === 'shared' ? 'greenplus_full_shared' : registered.databaseKey,
          };
        })().finally(() => {
          inflight.delete(storeId);
        });
        pending = { tier, task };
        inflight.set(storeId, pending);
      }
      const result = await pending.task;
      return json(res, 200, result);
    } catch {
      return json(res, 503, { error: 'Canonical provisioning unavailable or readback failed' });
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
