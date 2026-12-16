import { assertSupabaseOnlineBackend } from './backend-provider.mjs';
/** Server-only transport: public URLs remain browser-accessible, only the wire destination changes. */
export function supabaseWireUrl(input, env = process.env) {
  assertSupabaseOnlineBackend(env);
  const publicUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const internalUrl = env.GREENPLUS_SUPABASE_INTERNAL_URL;
  const url = new URL(input);
  if (!internalUrl) return url;
  const origin = new URL(publicUrl);
  const internal = new URL(internalUrl);
  const clean = u => !u.username && !u.password && !u.search && !u.hash && u.pathname === '/';
  if (!clean(origin) || !clean(internal) || origin.protocol !== 'http:' ||
      !['localhost','127.0.0.1'].includes(origin.hostname) || origin.port !== '54321' ||
      internal.origin !== 'http://host.docker.internal:54321' ||
      env.GREENPLUS_DOCKER_CONTAINER !== 'true' || env.VERCEL === '1') {
    throw new Error('Invalid local Supabase transport configuration');
  }
  if (url.origin !== origin.origin || url.username || url.password) throw new Error('Unexpected Supabase request origin');
  internal.pathname = url.pathname;
  internal.search = url.search;
  return internal;
}
export function createServerSupabaseFetch(env = process.env, fetcher = fetch) {
  return (input, init) => {
    const original = input instanceof Request ? input.url : String(input);
    const url = supabaseWireUrl(original, env);
    // Never follow a redirect with privileged headers to another origin.
    return fetcher(input instanceof Request ? new Request(url, input) : url, {...init, redirect:'error'});
  };
}
