/** Server-only identity provider, intentionally separate from business data transport. */
import { selectBackend } from './backend-provider.mjs';
import { createCanonicalIdentityFetch } from './canonical-client.mjs';

export function selectIdentityDb({online, createClient, env = process.env, fetcher = fetch}) {
  if (selectBackend(env) !== 'docker-multitenant') return online();
  // The placeholder credential is not a Supabase key. The transport removes it.
  // No cloud URL, cloud key or automatic fallback is consulted in Docker mode.
  return createClient('http://127.0.0.1:4200', 'greenplus-identity-transport-only', {
    global: {fetch: createCanonicalIdentityFetch(env, fetcher)},
    auth: {autoRefreshToken: false, persistSession: false, detectSessionInUrl: false},
  });
}
