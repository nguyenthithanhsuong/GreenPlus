/** Explicit application backend. Docker data-plane staging is not application parity. */
export const BACKENDS = Object.freeze(['supabase-online','supabase-local','docker-multitenant']);
export function selectBackend(env = process.env) {
  const explicit = env.GREENPLUS_BACKEND?.trim();
  if (explicit && !BACKENDS.includes(explicit)) throw Error('GREENPLUS_BACKEND must be supabase-online, supabase-local or docker-multitenant');
  if (explicit && env.GREENPLUS_DOCKER === 'true' && explicit !== 'supabase-local') throw Error('GREENPLUS_BACKEND conflicts with legacy GREENPLUS_DOCKER=true; remove the legacy flag');
  return explicit || (env.GREENPLUS_DOCKER === 'true' ? 'supabase-local' : 'supabase-online');
}
export function assertApplicationBackend(env = process.env) {
  const provider = selectBackend(env);
  if (provider === 'docker-multitenant') throw Error('Docker Multi-tenant application cutover BLOCKED: run npm run docker -- canonical check and review docs/DOCKER_MULTITENANT_SWAP.md. No Supabase fallback.');
  return provider;
}
