/** GREENPLUS_DOCKER is the only application backend selector. */
export const BACKENDS = Object.freeze(['supabase-online','docker-multitenant']);
export function selectBackend(env = process.env) {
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
    if (env.GREENPLUS_DOCKER_CONTAINER === 'true')
      throw Error('Host portal startup must not use container-only Docker networking.');
  }
  return provider;
}
export function assertSupabaseOnlineBackend(env = process.env) {
  const provider = selectBackend(env);
  if (provider !== 'supabase-online')
    throw Error('Supabase Online data access is disabled while GREENPLUS_DOCKER=true; use a certified canonical Docker transport.');
  return provider;
}
