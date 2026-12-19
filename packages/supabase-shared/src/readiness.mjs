import { createServerSupabaseFetch } from './server-transport.mjs';
import { selectBackend } from './backend-provider.mjs';
import { canonicalGatewayBase, canonicalBridgeHeaders } from './canonical-client.mjs';

async function supabaseDatabaseReady(env,fetcher){
  const base=env.NEXT_PUBLIC_SUPABASE_URL||env.SUPABASE_URL;
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!base||!key)return false;
  const request=createServerSupabaseFetch(env,fetcher);
  const result=await request(new URL('/rest/v1/gp_sessions?select=id&limit=0',base),{
    method:'GET',
    headers:{apikey:key,Authorization:`Bearer ${key}`},
    cache:'no-store',
    signal:AbortSignal.timeout(4000),
  });
  return result.ok;
}

async function canonicalDatabaseReady(env,fetcher){
  const key=env.GREENPLUS_CANONICAL_GATEWAY_KEY??env.CANONICAL_GATEWAY_KEY;
  const idKey=env.GREENPLUS_CANONICAL_IDENTITY_KEY??env.CANONICAL_IDENTITY_KEY;
  const hosted=env.VERCEL==='1';
  if(!/^[a-f0-9]{64}$/.test(idKey??'')||(!hosted&&!/^[a-f0-9]{64}$/.test(key??'')))return false;
  const base=canonicalGatewayBase(env);
  const bridge=canonicalBridgeHeaders(env);
  const request=(path,headers)=>fetcher(base+path,{
    method:'GET',headers:{...bridge,...headers},cache:'no-store',redirect:'error',
    signal:AbortSignal.timeout(4000),
  });
  // The HTTPS bridge exposes minimal liveness and authenticated identity reads.
  const [gateway,identity]=await Promise.all([
    hosted ? request('/health') : request('/ready',{'x-greenplus-canonical-key':key}),
    request('/v1/identity/rest/v1/stores?select=store_id&limit=0',{'x-greenplus-identity-key':idKey}),
  ]);
  if(!gateway.ok||!identity.ok)return false;
  const [payload,rows]=await Promise.all([gateway.json(),identity.json()]);
  if(!Array.isArray(rows)||rows.length!==0)return false;
  return hosted ? payload?.status==='live'
    : payload?.status==='catalog-ready'&&payload?.scopes===5&&payload?.applicationParity===false;
}

export async function supabaseOnlineDatabaseReady(env=process.env,fetcher=fetch){
  try{
    const values=[env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_URL].filter(Boolean);
    const key=env.SUPABASE_SERVICE_ROLE_KEY;
    if(!values.length||!key)return false;
    let origin;
    for(const value of values){
      const url=new URL(value);
      const host=url.hostname.toLowerCase();
      if(url.protocol!=='https:'||url.pathname!=='/'||url.username||url.password||url.search||url.hash||
        host==='localhost'||host.endsWith('.localhost')||host==='::1'||host==='[::1]'||
        /^127(?:\.\d{1,3}){3}$/.test(host))return false;
      if(origin&&url.origin!==origin)return false;
      origin=url.origin;
    }
    const onlineEnv={
      ...env,
      GREENPLUS_BACKEND:'supabase-online',
      GREENPLUS_DOCKER:'false',
      GREENPLUS_DOCKER_CONTAINER:'false',
      GREENPLUS_SUPABASE_INTERNAL_URL:'',
    };
    return await supabaseDatabaseReady(onlineEnv,fetcher);
  }catch{return false;}
}

/** Read-only dependency check. No raw response, URLs, tokens or exception details leave server. */
export async function databaseReady(env = process.env, fetcher = fetch) {
  return (await backendReadiness(env, fetcher)).ready;
}

export async function backendReadiness(env = process.env, fetcher = fetch) {
  let provider = null;
  try {
    provider = selectBackend(env);
    const ready = provider === 'docker-multitenant'
      ? await canonicalDatabaseReady(env,fetcher)
      : await supabaseDatabaseReady(env,fetcher);
    return { provider, ready };
  } catch { return { provider, ready: false }; }
}
