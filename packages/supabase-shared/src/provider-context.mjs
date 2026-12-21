import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage();
export function runtimeProviderEnabled(env = process.env) {
  // Hosted seminar deployments always use the central registry, independent of
  // the Vercel deployment label and any stale local selector copied into Vercel.
  // Missing routing config fails closed in controlRpc; never fall back to a DB.
  if (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview' ||
      (env.VERCEL === '1' && env.VERCEL_ENV !== 'development')) return true;

  // Compatibility for an explicitly launched local routing rehearsal.
  const mode = env.GREENPLUS_CONTROL_PLANE_MODE?.trim();
  if (!mode || mode === 'fixed') return false;
  if (mode !== 'preview') throw Error('Invalid control plane mode');
  return true;
}
export function currentProvider() { return context.getStore(); }
export function runWithProvider(snapshot, action) {
  if (!['supabase-online', 'docker-multitenant'].includes(snapshot?.provider) ||
      !Number.isSafeInteger(snapshot.version) || snapshot.version < 1) throw Error('Invalid provider snapshot');
  return context.run(Object.freeze({provider: snapshot.provider, version: snapshot.version}), action);
}
