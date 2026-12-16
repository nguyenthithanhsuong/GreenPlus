/** GREENPLUS_DOCKER is the only application backend selector. */
export const BACKENDS = Object.freeze(['supabase-online','docker-multitenant']);
export function selectBackend(env = process.env) {
  const flag = env.GREENPLUS_DOCKER?.trim() || 'false';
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
  if (provider === 'docker-multitenant') throw Error('GREENPLUS_DOCKER=true selects Docker Full Multi-tenancy, but full portal parity is not certified yet. Startup is blocked rather than falling back to Supabase; inspect npm run docker -- canonical plan and complete the Docker cutover gates.');
  return provider;
}
export function assertSupabaseOnlineBackend(env = process.env) {
  const provider = selectBackend(env);
  if (provider !== 'supabase-online')
    throw Error('Supabase Online data access is disabled while GREENPLUS_DOCKER=true; use a certified canonical Docker transport.');
  return provider;
}
