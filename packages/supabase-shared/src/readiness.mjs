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
  const base=canonicalGatewayBase(env);
  const bridge=canonicalBridgeHeaders(env);
  // On remote D4 bridge, /ready is excluded from bridge operator routes or /health + /v1/identity/rest/v1/stores proves readiness when gateway key is absent.
  if(/^[a-f0-9]{64}$/.test(key??'')){
    const response=await fetcher(base+'/ready',{
      method:'GET',
      headers:{'x-greenplus-canonical-key':key,...bridge},
      cache:'no-store',
      redirect:'error',
      signal:AbortSignal.timeout(4000),
    });
    if(!response.ok)return false;
    const payload=await response.json();
    return payload?.status==='catalog-ready'&&payload?.scopes===5&&payload?.applicationParity===false;
  }
  if(/^[a-f0-9]{64}$/.test(idKey??'')){
    const response=await fetcher(base+'/health',{
      method:'GET',
      headers:{...bridge},
      cache:'no-store',
      redirect:'error',
      signal:AbortSignal.timeout(4000),
    });
    if(!response.ok)return false;
    const idResp=await fetcher(base+'/v1/identity/rest/v1/stores?select=store_id&limit=0',{
      method:'GET',
      headers:{'x-greenplus-identity-key':idKey,...bridge},
      cache:'no-store',
      redirect:'error',
      signal:AbortSignal.timeout(4000),
    });
    return idResp.ok;
  }
  return false;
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
  try {
    if(selectBackend(env)==='docker-multitenant')return await canonicalDatabaseReady(env,fetcher);
    return await supabaseDatabaseReady(env,fetcher);
  } catch { return false; }
}
