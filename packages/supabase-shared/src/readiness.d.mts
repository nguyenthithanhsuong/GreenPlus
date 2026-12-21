export function databaseReady(env?: NodeJS.ProcessEnv, fetcher?: typeof fetch): Promise<boolean>;
export function backendReadiness(env?: NodeJS.ProcessEnv, fetcher?: typeof fetch): Promise<{
  provider: 'supabase-online' | 'docker-multitenant' | null;
  ready: boolean;
}>;
