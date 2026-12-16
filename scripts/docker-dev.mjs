// Start the three-tier Docker data plane and web portals against Supabase Online.
import { ensureAI, startExisting } from './docker-ops.mjs';
import { runWorkspace } from './dev-workspace.mjs';
import { assertApplicationBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { rootEnv } from './local-core.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');

export function startupGuidance(env) {
  if (env.GREENPLUS_DOCKER === 'true') {
    return [
      '[GreenPlus] Docker Full Multi-tenancy is selected, but portal parity and cutover gates are incomplete.',
      '[GreenPlus] No Supabase fallback was started. Inspect npm run docker -- canonical plan and complete the remaining gates.',
    ];
  }
  return [
    '[GreenPlus] Configure Supabase Online, then start or reconcile the three-tier stack with npm run docker:tier.',
  ];
}

export function onlineDockerWebEnv(base) {
  assertApplicationBackend(base);
  if (!base.NEXT_PUBLIC_SUPABASE_URL || !base.NEXT_PUBLIC_SUPABASE_ANON_KEY || !base.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error('Configure the Supabase Online URL, anon key, and service-role key in .env or .env.local.');

  const urls = [base.NEXT_PUBLIC_SUPABASE_URL, base.SUPABASE_URL].filter(Boolean);
  let origin;
  for (const value of urls) {
    let url;
    try { url = new URL(value); } catch { throw new Error('Supabase Online URL must be a valid HTTPS URL.'); }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.username || url.password || url.search || url.hash ||
        host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '[::1]' ||
        /^127(?:\.\d{1,3}){3}$/.test(host))
      throw new Error('npm run dev only accepts an HTTPS Supabase Online URL; local Supabase is disabled.');
    if (origin && url.origin !== origin)
      throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_URL must point to the same Supabase Online origin.');
    origin = url.origin;
  }

  const env = {
    ...base,
    GREENPLUS_BACKEND: 'supabase-online',
    GREENPLUS_DOCKER: 'false',
    GREENPLUS_TENANCY_DEMO: 'true',
    GREENPLUS_DOCKER_REMOTE_ENABLED: 'false',
    GREENPLUS_DOCKER_INTERNAL_ENABLED: 'false',
    GREENPLUS_TENANT_DATA_READ_PRODUCTS: 'false',
    GREENPLUS_TENANT_DATA_READ_CATEGORIES: 'false',
    GREENPLUS_AI_RUNTIME: 'docker',
    GREENPLUS_AI_SERVICE_URL: 'http://127.0.0.1:8100',
  };
  assertApplicationBackend(env);
  return env;
}

export async function main() {
  try {
    const webEnv = onlineDockerWebEnv(rootEnv());
    const aiState=ensureAI();
    if(aiState==='created')console.log('[GreenPlus] AI container was missing; built and started ai-assist.');
    if(aiState==='updated')console.log('[GreenPlus] AI container configuration changed; rebuilt and recreated ai-assist.');
    await startExisting({withAI:true,withExtras:false});
    console.log('[GreenPlus] Docker development ready: three-tier data services + AI; web portals use Supabase Online.');
    console.log('[GreenPlus] AI Docker service: http://127.0.0.1:8100 (packages/ai-core is a library, not a container).');
    await runWorkspace({root,withAI:true,withLab:true,withExtras:false,webEnv});
  } catch (error) {
    console.error(`[GreenPlus] BLOCKED: ${error.message}`);
    for (const line of startupGuidance(rootEnv())) console.error(line);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
