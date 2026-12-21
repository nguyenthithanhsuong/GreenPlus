/**
 * Single controlled local ingress bridge for Vercel D4 -> local Docker connectivity.
 * Listens on 127.0.0.1:4280 (behind an outbound HTTPS tunnel such as Cloudflare Tunnel).
 * Enforces GREENPLUS_BRIDGE_TOKEN + strict route allowlists; NEVER exposes Postgres 5432,
 * raw PostgREST, Docker socket, pgAdmin, Studio, SeaweedFS S3 8333, or raw /v1/tenants/ operator paths.
 */
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rootEnv } from './local-core.mjs';

function eqToken(supplied, expected) {
  return (
    typeof supplied === 'string' &&
    typeof expected === 'string' &&
    /^[a-f0-9]{64}$/.test(supplied) &&
    /^[a-f0-9]{64}$/.test(expected) &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
  );
}

const HOP_HEADERS = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);

function connectionHeaders(value) {
  return new Set(String(value ?? '').toLowerCase().split(',').map(part => part.trim()));
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

export function resolveBridgeUpstream(pathname, method, {
  gateway = 'http://127.0.0.1:4200',
  orchestrator = 'http://127.0.0.1:4210',
  storage = 'http://127.0.0.1:8340',
  ai = 'http://127.0.0.1:8100',
} = {}) {
  if (pathname === '/health' && method === 'GET') {
    return { kind: 'local-health' };
  }
  // Canonical gateway allowlist: app/portal/identity/public/control only; NO /v1/tenants/ operator routes!
  if (pathname === '/gateway/health' && method === 'GET') {
    return { target: gateway, upstreamPath: '/health', requireBridgeToken: false };
  }
  if (/^\/gateway\/v1\/(?:identity|portal|app|public|control)\//.test(pathname)) {
    return { target: gateway, upstreamPath: pathname.slice('/gateway'.length), requireBridgeToken: true };
  }
  if ((pathname === '/orchestrator/v1/operator/inventory' && method === 'GET') || (pathname === '/orchestrator/v1/operator/action' && method === 'POST')) {
    return { target: orchestrator, upstreamPath: pathname.slice('/orchestrator'.length), requireBridgeToken: true };
  }
  if (pathname === '/orchestrator/v1/provision' && method === 'POST') {
    return { target: orchestrator, upstreamPath: '/v1/provision', requireBridgeToken: true };
  }
  if (pathname === '/orchestrator/v1/infrastructure' && method === 'GET') {
    return { target: orchestrator, upstreamPath: '/v1/infrastructure', requireBridgeToken: true };
  }
  if (pathname === '/storage/ready' && method === 'GET') {
    return { target: storage, upstreamPath: '/ready', requireBridgeToken: true };
  }
  if (/^\/storage\/v1\/public\//.test(pathname) && ['GET', 'HEAD'].includes(method)) {
    return { target: storage, upstreamPath: pathname.slice('/storage'.length), requireBridgeToken: false };
  }
  if (/^\/storage\/v1\/signed\//.test(pathname) && ['PUT', 'OPTIONS'].includes(method)) {
    return { target: storage, upstreamPath: pathname.slice('/storage'.length), requireBridgeToken: false };
  }
  if (/^\/storage\/v1\/(?:objects|sign|private)\//.test(pathname)) {
    return { target: storage, upstreamPath: pathname.slice('/storage'.length), requireBridgeToken: true };
  }
  if (pathname === '/ai/health' && method === 'GET') {
    return { target: ai, upstreamPath: '/health', requireBridgeToken: true };
  }
  if (/^\/ai\/v1\/(?:forecast|promotion|chat|recipes|complaints)$/.test(pathname) && method === 'POST') {
    return { target: ai, upstreamPath: pathname.slice('/ai'.length), requireBridgeToken: true };
  }
  return null;
}

export function createRemoteBridge({
  bridgeToken,
  upstreams,
  fetcher = fetch,
} = {}) {
  if (!/^[a-f0-9]{64}$/.test(bridgeToken ?? '')) {
    throw Error('GREENPLUS_BRIDGE_TOKEN must be a 64-char hex secret');
  }
  return createServer(async (req, res) => {
    try {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const route = resolveBridgeUpstream(u.pathname, req.method ?? 'GET', upstreams);
      if (!route) {
        return sendJson(res, 404, { error: 'Bridge route not allowed' });
      }
      if (route.kind === 'local-health') {
        return sendJson(res, 200, { status: 'live', service: 'greenplus-remote-bridge' });
      }
      if (route.requireBridgeToken && !eqToken(req.headers['x-greenplus-bridge-token'], bridgeToken)) {
        return sendJson(res, 401, { error: 'Unauthorized bridge request' });
      }
      const headers = new Headers();
      const nominated = connectionHeaders(req.headers.connection);
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        const lower = k.toLowerCase();
        if (HOP_HEADERS.has(lower) || nominated.has(lower) ||
            ['host', 'content-length', 'x-greenplus-bridge-token', 'x-greenplus-canonical-key',
              'cf-access-client-id', 'cf-access-client-secret', 'cf-access-jwt-assertion'].includes(lower)) continue;
        if (lower === 'x-greenplus-control-token' && !route.upstreamPath.startsWith('/v1/operator/')) continue;
        headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }
      const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET');
      let bodyBytes;
      if (hasBody) {
        let total = 0;
        const chunks = [];
        for await (const chunk of req) {
          total += chunk.length;
          if (total > 52 * 1024 * 1024) return sendJson(res, 413, { error: 'Payload too large' });
          chunks.push(chunk);
        }
        bodyBytes = Buffer.concat(chunks);
      }
      const upstream = await fetcher(`${route.target}${route.upstreamPath}${u.search}`, {
        method: req.method,
        headers,
        body: bodyBytes,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(120000),
      });
      const outHeaders = { 'X-Content-Type-Options': 'nosniff' };
      const upstreamNominated = connectionHeaders(upstream.headers.get('connection'));
      upstream.headers.forEach((v, k) => {
        const lower = k.toLowerCase();
        // Fetch decodes compressed bodies; the original representation length is no longer valid.
        if (!HOP_HEADERS.has(lower) && !upstreamNominated.has(lower) &&
            !['content-encoding', 'content-length', 'set-cookie'].includes(lower)) {
          outHeaders[k] = v;
        }
      });
      const cookies = upstream.headers.getSetCookie();
      if (cookies.length && !upstreamNominated.has('set-cookie')) outHeaders['set-cookie'] = cookies;
      res.writeHead(upstream.status, outHeaders);
      if (req.method === 'HEAD' || !upstream.body) return res.end();
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch {
      if (!res.headersSent && !res.destroyed) {
        return sendJson(res, 503, { error: 'Bridge upstream unavailable' });
      }
      if (!res.destroyed) res.destroy();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const env = { ...rootEnv(), ...process.env };
  const token = env.GREENPLUS_BRIDGE_TOKEN;
  const port = Number(env.GREENPLUS_BRIDGE_PORT || 4280);
  const server = createRemoteBridge({ bridgeToken: token });
  server.listen(port, '127.0.0.1', () => {
    console.log(`[GreenPlus] Controlled D4 remote bridge listening on http://127.0.0.1:${port}`);
  });
}
