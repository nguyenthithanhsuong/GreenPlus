/** Fast local demo launcher. Reuse existing resources; never build, migrate or remove data. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { registry, resumeDynamic } from './tenant-runtime-inventory.mjs';
import { readRootEnv, PROJECT_ROOT } from './lib/root-env.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = value => /^[a-f0-9]{64}$/.test(value ?? '');
const FIXED = [
  ['greenplus-three-tier', ['catalog-db','full-shared-db','full-enterprise-a-db','full-enterprise-b-db']],
  ['greenplus-three-tier', ['canonical-catalog-rest','canonical-shared-rest','canonical-enterprise-a-rest','canonical-enterprise-b-rest','canonical-identity-rest']],
  ['greenplus-three-tier', ['canonical-gateway']],
];
const EXTRAS = [['greenplus-services',['storage']],['greenplus-services',['storage-gateway','ai-assist']]];

export function tunnelOrigin(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || !/^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname) ||
      u.port || u.username || u.password || u.pathname !== '/' || u.search || u.hash) {
    throw Error('Expected a real HTTPS Quick Tunnel origin');
  }
  return u.origin;
}
export function extractTunnel(text) {
  const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s|]|$)/i);
  return match ? tunnelOrigin(match[0]) : null;
}
export function namedTunnelOrigin(value) {
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||
     !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(u.hostname)||
     !/[a-z]{2,}$/i.test(u.hostname)||/\.(?:trycloudflare\.com|local|internal|localhost|test|invalid|example)$/i.test(u.hostname))
    throw Error('Expected configured public HTTPS named tunnel origin');
  return u.origin;
}
export function hostedUrls(origin, named=false) {
  const base = named ? namedTunnelOrigin(origin) : tunnelOrigin(origin);
  return {
    GREENPLUS_CANONICAL_GATEWAY_URL: base+'/gateway',
    GREENPLUS_PROVISIONER_URL: base+'/orchestrator/v1/provision',
    GREENPLUS_STORAGE_INTERNAL_URL: base+'/storage',
    GREENPLUS_STORAGE_PUBLIC_ORIGIN: base+'/storage',
    GREENPLUS_AI_SERVICE_URL: base+'/ai',
  };
}
export function safePort(value, fallback) {
  const port = Number(value || fallback);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid local service port');
  return port;
}
export function existingContainer(project, service, entry) {
  if (entry?.labels?.['com.docker.compose.project'] !== project ||
      entry?.labels?.['com.docker.compose.service'] !== service) throw Error('Unexpected container ownership: '+project+'/'+service);
  return entry.running === true;
}
function docker(args) {
  return execFileSync('docker', args, { cwd: PROJECT_ROOT, encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore','pipe','pipe'] }).trim();
}
function assertLocalDocker() {
  const endpoint = process.env.DOCKER_HOST || docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']);
  if (!/^(unix:\/\/|npipe:\/\/)/.test(endpoint)) throw Error('Local Docker context required; refusing remote engine');
}
function ensureGroup(project, services, required=true) {
  for (const service of services) {
    const name = project+'-'+service+'-1';
    let data;
    try {
      data = JSON.parse(docker(['inspect','--format','{"labels":{{json .Config.Labels}},"running":{{json .State.Running}}}',name]));
    } catch {
      if (required) throw Error('Missing/unreachable '+name+'; restore existing canonical stack first. No rebuild attempted.');
      console.warn('[OPTIONAL] '+name+' unavailable; no new container created.');
      continue;
    }
    if (existingContainer(project,service,data)) { console.log('[REUSE] '+name); continue; }
    docker(['start',name]); console.log('[START] '+name);
  }
}
async function get(url, headers={}) {
  try {
    const r = await fetch(url,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3500)});
    let body; try { body=await r.json(); } catch {}
    return {status:r.status,body};
  } catch { return {status:0}; }
}
async function waitFor(label, probe, accept, timeout=45000) {
  const until=Date.now()+timeout;
  do {
    const result=await probe();
    if (accept(result)) { console.log('[READY] '+label); return result; }
    if (result.status===401 || result.status===403) throw Error(label+' denied; check matching local credentials and the bridge token');
    await sleep(700);
  } while (Date.now()<until);
  throw Error(label+' not ready; inspect existing service logs. No data removed.');
}
function cloudflaredBinary() {
  const candidates = [join(homedir(),'cloudflared','cloudflared.exe'),join(homedir(),'Downloads','cloudflared-windows-amd64.exe')];
  return process.platform === 'win32' && candidates.find(existsSync) || 'cloudflared';
}
export async function main(args=process.argv.slice(2)) {
  if (args.some(a=>!a.startsWith('--url=')) || args.length>1) throw Error('Usage: npm run docker:live [-- --url=https://...trycloudflare.com]');
  const quick = args.length ? tunnelOrigin(args[0].slice(6)) : null;
  const infraFile = resolve(PROJECT_ROOT,'docker/three-tier/.env');
  if (!existsSync(infraFile)) throw Error('Generated Docker infrastructure env missing; prepare canonical Docker first.');
  const infra=parseEnv(readFileSync(infraFile,'utf8'));
  const env=readRootEnv(PROJECT_ROOT,{...infra,...process.env});
  const named=env.GREENPLUS_NAMED_TUNNEL_ORIGIN?.trim() ? namedTunnelOrigin(env.GREENPLUS_NAMED_TUNNEL_ORIGIN.trim()) : null;
  if(named && quick) throw Error('Remove --url when named tunnel is configured');
  const existing=named||quick;
  const cfId=env.GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_ID?.trim(),cfSecret=env.GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_SECRET?.trim();
  if(Boolean(cfId)!==Boolean(cfSecret))throw Error('Configure both Cloudflare Access service token fields or neither');
  const accessHeaders=cfId?{'CF-Access-Client-Id':cfId,'CF-Access-Client-Secret':cfSecret}:{};
  const bridgeToken=env.GREENPLUS_BRIDGE_TOKEN;
  const identityKey=env.GREENPLUS_CANONICAL_IDENTITY_KEY || env.CANONICAL_IDENTITY_KEY;
  if (!hex(bridgeToken)) throw Error('GREENPLUS_BRIDGE_TOKEN must be 64 lowercase hex characters in root .env');
  if (!hex(identityKey)) throw Error('Canonical identity key missing; restore existing key, do not regenerate');
  if (!env.GREENPLUS_CONTROL_PLANE_URL || !env.GREENPLUS_CONTROL_PLANE_ANON_KEY || !env.GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY)
    throw Error('Configure Control Plane URL, anon and service role in local root .env for the operator');
  const bridgePort=safePort(env.GREENPLUS_BRIDGE_PORT,4280);
  const provisionPort=safePort(env.GREENPLUS_PROVISIONER_PORT,4210);
  // The existing Remote Bridge forwards to the fixed canonical provisioner port.
  if (provisionPort!==4210 || bridgePort===provisionPort || bridgePort===4200) throw Error('Use provisioner port 4210 and a distinct Bridge port');
  const loopback='http://127.0.0.1';
  const bridge=loopback+':'+bridgePort;
  const provision=loopback+':'+provisionPort;
  const identityPath='/v1/identity/rest/v1/stores?select=store_id&limit=0';
  const identityHeaders={'x-greenplus-identity-key':identityKey};
  const bridgeHeaders={'x-greenplus-bridge-token':bridgeToken,...identityHeaders};
  const identityReady=r=>r.status===200 && Array.isArray(r.body) && r.body.length===0;
  const live=r=>r.status===200 && r.body?.status==='live';
  const children=new Set();
  let stopping=false, childFailed=null;
  function cleanup() { stopping=true; for(const child of children) if(child.exitCode===null) child.kill(); }
  function stop() { cleanup(); process.exitCode=0; }
  process.once('SIGINT',stop); process.once('SIGTERM',stop);
  function launch(binary,argv,options={}) {
    if(stopping)throw Error('Launcher stopped');
    const child=spawn(binary,argv,{cwd:PROJECT_ROOT,windowsHide:true,shell:false,stdio:'inherit',...options});
    children.add(child);
    child.on('error',()=>{if(!stopping)childFailed='Could not start '+binary;});
    child.on('exit',code=>{if(!stopping)childFailed='A managed service stopped (exit '+code+')';});
    return child;
  }
  async function ensureHttp(label,base,service,script) {
    const health=await get(base+'/health');
    if (health.status!==0) {
      if (!live(health)||health.body.service!==service) throw Error('Unexpected listener on '+base+'; refusing to replace it');
      console.log('[REUSE] '+label);
      return;
    }
    launch(process.execPath,[resolve(PROJECT_ROOT,'scripts',script)],{env});
    await waitFor(label,()=>get(base+'/health'),r=>live(r)&&r.body.service===service,20000);
  }
  async function checks(base) {
    const access=base===bridge?{}:accessHeaders;
    await waitFor('Bridge liveness',()=>get(base+'/health',access),r=>live(r)&&r.body.service==='greenplus-remote-bridge');
    await waitFor('Gateway via bridge',()=>get(base+'/gateway/health',access),live);
    await waitFor('Authenticated identity via bridge',()=>get(base+'/gateway'+identityPath,{...access,...bridgeHeaders}),identityReady);
    const denied=await get(base+'/gateway'+identityPath,access);
    if(denied.status!==401)throw Error('Bridge unauthenticated request was not denied; refusing tunnel');
    console.log('[PASS] Unauthenticated identity access denied');
  }
  try {
    if(!existing) {
      try{execFileSync(cloudflaredBinary(),['--version'],{stdio:'ignore',timeout:5000,windowsHide:true});}
      catch{throw Error('cloudflared not found. Install at %USERPROFILE%/cloudflared/cloudflared.exe or on PATH.');}
    }
    assertLocalDocker();
    // Fixed infrastructure is required by /ready. Resume dynamic tenant resources only when catalog-bound.
    ensureGroup(...FIXED[0]);
    let tenantRows;
    const catalogDeadline=Date.now()+180000;
    do { try { tenantRows=registry(); break; } catch { await sleep(1500); } } while(Date.now()<catalogDeadline);
    if(!tenantRows)throw Error('Catalog DB not ready; no tenant resources started');
    resumeDynamic(tenantRows);
    for(const [project,services] of FIXED.slice(1)) ensureGroup(project,services);
    for(const [project,services] of EXTRAS) ensureGroup(project,services,false);
    await waitFor('Canonical Gateway',()=>get(loopback+':4200/health'),live);
    await waitFor('Canonical identity DB',()=>get(loopback+':4200'+identityPath,identityHeaders),identityReady,240000);
    await ensureHttp('Provisioner',provision,'canonical-provision-orchestrator','canonical-provision-service.mjs');
    await ensureHttp('Remote Bridge',bridge,'greenplus-remote-bridge','canonical-remote-bridge.mjs');
    await checks(bridge);
    const storageKey=env.GREENPLUS_STORAGE_HTTP_KEY;
    const storage=hex(storageKey)?await get(bridge+'/storage/ready',{...bridgeHeaders,'x-greenplus-storage-key':storageKey}):{status:0};
    console.log(storage.status===200&&storage.body?.status==='ready'?'[READY] Storage through bridge':'[OPTIONAL] Storage unavailable; check key/services and storage bridge patch.');
    const ai=await get(bridge+'/ai/health',bridgeHeaders);
    console.log(ai.status===200&&ai.body?.status==='ok'?'[READY] AI health through bridge':'[OPTIONAL] AI health unavailable.');
    let origin=existing;
    if(!origin) {
      console.log('[START] Cloudflare Quick Tunnel');
      const child=launch(cloudflaredBinary(),['tunnel','--url',bridge],{stdio:['ignore','pipe','pipe']});
      let buffer='';
      const gotUrl=chunk=>{
        const str=chunk.toString();process.stdout.write(str);
        buffer=(buffer+str).slice(-8192);
        origin ||= extractTunnel(buffer);
      };
      child.stdout.on('data',gotUrl);child.stderr.on('data',gotUrl);
      const deadline=Date.now()+45000;
      while(!origin&&!stopping&&!childFailed&&Date.now()<deadline)await sleep(200);
      if(!origin)throw Error(childFailed||'Cloudflare URL not received within 45 seconds');
    } else console.log(named?'[REUSE] Named Cloudflare Tunnel (Windows service/external connector)':'[REUSE] Existing Quick Tunnel URL (external process)');
    await checks(origin);
    console.log('\n[VERCEL] Set these public URLs once for a named tunnel (redeploy only when configuration changes):');
    for(const [key,value] of Object.entries(hostedUrls(origin,Boolean(named))))console.log(key+'='+value);
    console.log('\n[BRIDGE LIVE] Transport verified, not full Vercel/application parity. Keep this terminal open. Ctrl+C stops only launcher-owned processes; Docker is left running.');
    while(!stopping&&!childFailed)await sleep(500);
    if(childFailed)throw Error(childFailed);
  } finally {
    cleanup();process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(e=>{console.error('[BLOCKED]',e.message);process.exitCode=1;});
