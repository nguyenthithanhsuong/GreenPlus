import { currentProvider, runWithProvider, runtimeProviderEnabled } from './provider-context.mjs';

const providers = ['supabase-online', 'docker-multitenant'];
function controlBase(env) {
  const url = new URL(env.GREENPLUS_CONTROL_PLANE_URL ?? '');
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !/^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname)) throw Error('Dedicated hosted Supabase control project required');
  for (const business of [env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_URL].filter(Boolean)) {
    if (new URL(business).origin === url.origin) throw Error('Control and business projects must differ');
  }
  return url.origin;
}
export function controlConfig(env = process.env) {
  const base = controlBase(env);
  const key = env.GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY;
  if (!key || key === env.SUPABASE_SERVICE_ROLE_KEY) throw Error('Missing independent control credential');
  return {base, key};
}
export async function controlRpc(name, body = {}, env = process.env, fetcher = fetch) {
  if (!['gp_cp_acquire','gp_cp_release','gp_cp_status','gp_cp_change','gp_cp_maintenance_begin','gp_cp_maintenance_finish','gp_cp_diagnostic_begin'].includes(name)) throw Error('Invalid control operation');
  const routing = name==='gp_cp_acquire' || name==='gp_cp_release';
  let base,key;
  if (routing) {
    base=controlBase(env);
    key=env.GREENPLUS_CONTROL_PLANE_ANON_KEY;
    const router=env.GREENPLUS_CONTROL_PLANE_ROUTER_KEY;
    if (!key || !/^[a-f0-9]{64}$/.test(router??'') || key===env.GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY)
      throw Error('Missing independent routing credentials');
    body={...body,p_router_key:router};
  } else ({base,key}=controlConfig(env));
  const response = await fetcher(base + '/rest/v1/rpc/' + name, {
    method:'POST',headers:{apikey:key,...(key.startsWith('sb_publishable_')||key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error('Control database unavailable');
  const raw = await response.text();
  return raw ? JSON.parse(raw) : null;
}
export function previewBlockedPath(path) {
  // Cross-request workflows need explicit provider binding before the pilot can allow them.
  return /\/(?:payments?|confirm-payment|cron|stream|tenant-demo|signed-upload|oauth|webhook|subscriptions|group-buy)(?:\/|$)/i.test(path)
    || /\/api\/account-security\/(?:google|oauth)/i.test(path);
}
const unavailable = (message, status=503) => Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}});
export function withProviderRoute(handler, { env = process.env, rpc = controlRpc } = {}) {
  return async function (...args) {
    let enabled;
    try { enabled = runtimeProviderEnabled(env); } catch { return unavailable('Provider routing configuration unavailable'); }
    if (!enabled || currentProvider()) return handler.apply(this,args);
    const request = args[0];
    if (request?.url) {
      const path = new URL(request.url).pathname;
      if (previewBlockedPath(path)) return unavailable('Operation not certified for runtime provider demo',409);
      const method = request.method ?? 'GET';
      // Hosted demo is read-only for business data; only existing business login/logout may write.
      if (!['GET','HEAD','OPTIONS'].includes(method) && !/\/api\/(?:shipper\/)?auth\/(?:sign-in|sign-out)$/.test(path))
        return unavailable('Business mutations are disabled in provider demo',409);
    }
    let snapshot;
    try { snapshot = await rpc('gp_cp_acquire',{},env); } catch { return unavailable('Control plane unavailable'); }
    if (snapshot?.paused) return unavailable('Provider transition in progress');
    if (!providers.includes(snapshot?.provider) || !Number.isSafeInteger(snapshot.version) ||
        typeof snapshot.lease !== 'string' || !/^[0-9a-f-]{36}$/i.test(snapshot.lease)) return unavailable('Invalid provider configuration');
    try {
      return await runWithProvider(snapshot,async () => {
        const result = await handler.apply(this,args);
        if (result instanceof Response) {
          const headers = new Headers(result.headers);
          headers.set('Cache-Control','private, no-store');
          headers.set('X-GreenPlus-Provider',snapshot.provider);
          headers.set('X-GreenPlus-Routing-Version',String(snapshot.version));
          return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
        }
        return result;
      });
    } finally {
      // A release failure intentionally keeps a lease and blocks activation.
      try { await rpc('gp_cp_release',{p_lease:snapshot.lease},env); }
      catch { /* no fallback, no forced lease deletion */ }
    }
  };
}

/** Server-rendered page identity checks also need a provider snapshot. */
export async function withProviderRead(action, env = process.env, rpc = controlRpc) {
  if (!runtimeProviderEnabled(env) || currentProvider()) return action();
  const snapshot = await rpc('gp_cp_acquire',{},env);
  if (snapshot?.paused || !providers.includes(snapshot?.provider) || !Number.isSafeInteger(snapshot.version)
      || typeof snapshot.lease !== 'string' || !/^[0-9a-f-]{36}$/i.test(snapshot.lease)) throw Error('Control plane unavailable');
  try { return await runWithProvider(snapshot,action); }
  finally { try { await rpc('gp_cp_release',{p_lease:snapshot.lease},env); } catch { /* keep lock if release fails */ } }
}
