import { createServerSupabaseFetch } from './server-transport.mjs';
/** Read-only dependency check. No raw response, URLs, tokens or exception details leave server. */
export async function databaseReady(env = process.env, fetcher = fetch) {
  try {
    const base = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return false;
    const request = createServerSupabaseFetch(env, fetcher);
    const result = await request(new URL('/rest/v1/gp_sessions?select=id&limit=0', base), {
      method:'GET', headers:{apikey:key, Authorization:`Bearer ${key}`},
      cache:'no-store', signal:AbortSignal.timeout(4000),
    });
    return result.ok;
  } catch { return false; }
}
