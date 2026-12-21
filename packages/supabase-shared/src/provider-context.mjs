import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage();
export function runtimeProviderEnabled(env = process.env) {
  const mode = env.GREENPLUS_CONTROL_PLANE_MODE?.trim();
  if (!mode || mode === 'fixed') return false;
  if (mode !== 'preview') throw Error('Invalid control plane mode');
  if (env.VERCEL_ENV === 'production') throw Error('Runtime provider pilot is not certified for production');
  return true;
}
export function currentProvider() { return context.getStore(); }
export function runWithProvider(snapshot, action) {
  if (!['supabase-online', 'docker-multitenant'].includes(snapshot?.provider) ||
      !Number.isSafeInteger(snapshot.version) || snapshot.version < 1) throw Error('Invalid provider snapshot');
  return context.run(Object.freeze({provider: snapshot.provider, version: snapshot.version}), action);
}
