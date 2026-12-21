import { currentProvider, runtimeProviderEnabled } from './provider-context.mjs';
/** Fixed deployment or trusted per-request control-plane snapshot (preview). */
export const BACKENDS = Object.freeze(['supabase-online','docker-multitenant']);
const localGateway = 'http://127.0.0.1:4200';
const privateContainerGateway = 'http://canonical-gateway:4200';
const isLoopback = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
const isPrivateHost = host => isLoopback(host) || /^10\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|\.local$|\.internal$/i.test(host);

export function canonicalGatewayBase(env = process.env) {
  const raw = env.GREENPLUS_CANONICAL_GATEWAY_URL?.trim();
  if (env.GREENPLUS_DOCKER_CONTAINER === 'true' && env.VERCEL !== '1') {
    if (raw !== privateContainerGateway)
      throw Error('Canonical web containers require the private canonical-gateway:4200 endpoint');
    return privateContainerGateway;
  }
  let url;
  try { url = new URL(raw || localGateway); }
  catch { throw Error('Invalid GREENPLUS_CANONICAL_GATEWAY_URL'); }
  if (url.username || url.password || url.search || url.hash
    || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))))
    throw Error('Unsafe GREENPLUS_CANONICAL_GATEWAY_URL');
  if (env.VERCEL === '1' && (url.protocol !== 'https:' || isPrivateHost(url.hostname)))
    throw Error('Vercel Docker mode requires public HTTPS GREENPLUS_CANONICAL_GATEWAY_URL');
  return url.origin + url.pathname.replace(/\/$/, '');
}
export function selectBackend(env = process.env) {
  if (env === process.env && runtimeProviderEnabled(env)) {
    const snapshot = currentProvider();
    if (!snapshot) throw Error('Runtime provider requires a trusted request snapshot');
    return snapshot.provider;
  }
  const canonicalFlag = env.GREENPLUS_DOCKER?.trim();
  const legacyFlag = env.GreenPlus_Docker?.trim();
  if (canonicalFlag !== undefined && legacyFlag !== undefined && canonicalFlag !== legacyFlag)
    throw Error('GREENPLUS_DOCKER conflicts with legacy GreenPlus_Docker; remove the legacy setting');
  const flag = canonicalFlag ?? legacyFlag ?? 'false';
  if (flag !== 'true' && flag !== 'false') throw Error('GREENPLUS_DOCKER must be exactly true or false');
  const selected = flag === 'true' ? 'docker-multitenant' : 'supabase-online';
  const legacy = env.GREENPLUS_BACKEND?.trim();
  if (legacy && !BACKENDS.includes(legacy))
    throw Error('GREENPLUS_BACKEND is retired as a mode selector; use GREENPLUS_DOCKER=true|false');
  if (legacy && legacy !== selected)
    throw Error(`GREENPLUS_BACKEND conflicts with GREENPLUS_DOCKER=${flag}; remove GREENPLUS_BACKEND and select mode with GREENPLUS_DOCKER only`);
  return selected;
}
export function assertApplicationBackend(env = process.env) {
  const provider = selectBackend(env);
  if (provider === 'docker-multitenant') {
    if (!/^[a-f0-9]{64}$/.test(env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? '') ||
        !/^[a-f0-9]{64}$/.test(env.GREENPLUS_CANONICAL_GATEWAY_KEY ?? '') ||
        !/^[a-f0-9]{64}$/.test(env.GREENPLUS_STORAGE_HTTP_KEY ?? '') ||
        Buffer.byteLength(env.AUTH_HANDOFF_SECRET || env.AUTH_SESSION_SECRET || '') < 32)
      throw Error('Docker application configuration is incomplete; run npm run update to prepare canonical identity, gateway, Storage, and auth credentials.');
    canonicalGatewayBase(env);
  }
  return provider;
}
export function assertSupabaseOnlineBackend(env = process.env) {
  const provider = selectBackend(env);
  if (provider !== 'supabase-online')
    throw Error('Supabase Online data access is disabled while GREENPLUS_DOCKER=true; use a certified canonical Docker transport.');
  return provider;
}
