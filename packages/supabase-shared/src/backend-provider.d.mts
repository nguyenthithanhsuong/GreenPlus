export type Backend = 'supabase-online' | 'supabase-local' | 'docker-multitenant';
export const BACKENDS: readonly Backend[];
export function selectBackend(env?: Record<string,string|undefined>): Backend;
export function assertApplicationBackend(env?: Record<string,string|undefined>): Exclude<Backend,'docker-multitenant'>;
export function assertSupabaseOnlineBackend(env?: Record<string,string|undefined>): 'supabase-online';
