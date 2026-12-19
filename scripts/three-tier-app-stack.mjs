/** Optional full WEB stack. Supabase remains the business provider.
 * Three-tier Admin sandbox is opt-in; no implicit Cloud fallback or volume deletion. */
import { assertApplicationBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { request } from 'node:http';
import { localDockerSettings } from './three-tier-connect-admin.mjs';
import { rootEnv, localRequested, readLocalCore, localWebEnv, assertLocalDocker } from './local-core.mjs';
import { docker, retireLegacyServices } from './docker-ops.mjs';
const root = resolve(import.meta.dirname, '..');
const action = process.argv[2] ?? 'help';
const flags = process.argv.slice(3);
const lab = flags.includes('--lab');
const gateway = flags.includes('--gateway');
const useAI = flags.includes('--ai');
const composeArgs = ['compose', '-f', 'docker-compose.yml', ...(lab ? ['-f','docker-compose.three-tier.yml'] : []), ...(useAI ? ['-f','docker-compose.ai.yml'] : [])];
const secretFile = resolve(root, 'docker/three-tier/.env');
function run(command, args, env, timeout = 900000) {
  const result = spawnSync(command, args, {cwd:root, stdio:'inherit', timeout, windowsHide:true, env:{...process.env,...env}});
  if (result.error) throw new Error(result.error.code === 'ETIMEDOUT' ? 'Docker timed out; inspect running containers before retrying.' : 'Cannot run Docker. Check Docker Desktop and CLI.');
  if (result.status !== 0) throw new Error(`Command failed (exit ${result.status}); no volumes were removed.`);
}
function bridgeEnv() {
  if (!existsSync(secretFile)) throw new Error('Missing Docker sandbox .env. Run node scripts/three-tier-docker.mjs init.');
  const settings = localDockerSettings(readFileSync(secretFile, 'utf8'));
  return { GREENPLUS_DOCKER_GATEWAY_KEY: settings.GREENPLUS_DOCKER_GATEWAY_KEY };
}
export function containerWebEnv(base, local, {gateway=false, useAI=false}={}) {
  assertApplicationBackend(base);
  const env = local ? localWebEnv(base,local) : {...base};
  const url = new URL(env.NEXT_PUBLIC_SUPABASE_URL || '');
  if (local ? url.origin !== 'http://127.0.0.1:54321' : url.protocol !== 'https:') throw Error('Invalid selected database provider. Cloud requires HTTPS; Local requires prepared Supabase Local.');
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('Invalid Supabase origin');
  for (const name of ['NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']) if (!env[name]) throw Error('Missing required runtime configuration: '+name);
  if (Buffer.byteLength(env.AUTH_HANDOFF_SECRET || env.AUTH_SESSION_SECRET || '') < 32) throw Error('Missing 32+ byte shared session secret');
  if (useAI && Buffer.byteLength(env.GREENPLUS_AI_SERVICE_KEY || '') < 32) throw Error('Configure 32+ byte AI key or omit --ai');
  return {...env,
    GREENPLUS_BACKEND: local ? 'supabase-local' : 'supabase-online',
    GREENPLUS_SUPABASE_INTERNAL_URL: local ? 'http://host.docker.internal:54321' : '',
    GREENPLUS_DOCKER_AI_RUNTIME: useAI ? 'docker' : 'serverless',
    GREENPLUS_DOCKER_WEB_ADMIN_URL: gateway ? 'http://admin.localhost:8080' : 'http://localhost:3100',
    GREENPLUS_DOCKER_WEB_MANAGER_URL: gateway ? 'http://manager.localhost:8080' : 'http://localhost:3101',
    GREENPLUS_DOCKER_WEB_CLIENT_URL: gateway ? 'http://client.localhost:8080' : 'http://localhost:3103',
    GREENPLUS_DOCKER_WEB_SHIPPER_URL: gateway ? 'http://shipper.localhost:8080' : 'http://localhost:3102',
  };
}
async function selectedEnv(){
  const base=rootEnv();
  assertApplicationBackend(base);
  const local=localRequested(base);
  if(!local&&!flags.includes('--cloud'))throw Error('Set GREENPLUS_DOCKER=true and prepare Local, or explicitly pass --cloud. No implicit Cloud fallback.');
  if(local&&flags.includes('--cloud'))throw Error('Local and --cloud conflict; select exactly one provider.');
  return {...containerWebEnv(base, local?await readLocalCore():null,{gateway,useAI}), ...(lab?bridgeEnv():{})};
}
function compose(args, env, timeout) { run('docker', [...composeArgs, ...args], env, timeout); }
function gatewayReady(app) {
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:8080,path:'/api/ready',headers:{Host:`${app}.localhost:8080`},timeout:10000},res=>{
      let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>1024)req.destroy(Error('Invalid readiness body'));});
      res.on('end',()=>{try{resolve(res.statusCode===200&&JSON.parse(body).service===`web-${app}`);}catch{resolve(false);}});
    });req.on('timeout',()=>req.destroy(Error('Gateway timeout')));req.on('error',reject);req.end();
  });
}
async function checkWeb(env) {
  for (const [app,port] of [['admin',3100],['manager',3101],['shipper',3102],['client',3103]]) {
    const res=await fetch(`http://127.0.0.1:${port}/api/ready`,{redirect:'error',signal:AbortSignal.timeout(10000)});
    const body=await res.json().catch(()=>null);
    if(!res.ok||body?.status!=='ready'||body?.service!==`web-${app}`)throw Error(`${app}: database readiness failed`);
    // Verify API routing on the gateway with explicit vhost (DNS-independent).
    if(!await gatewayReady(app))throw Error(`${app}: Nginx routed request to wrong portal`);
    if(useAI) {
      // Read-only inference, no database or provider writes; executed within each app network namespace.
      const source=`fetch('http://ai-assist:8100/v1/complaints',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-AI-Service-Key':process.env.GREENPLUS_AI_SERVICE_KEY},body:JSON.stringify({store_id:'00000000-0000-4000-8000-000000000000',text:'GreenPlus connection probe'}),signal:AbortSignal.timeout(10000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`;
      compose(['exec','-T',`web-${app}`,'node','-e',source],env,20000);
    }
    console.log(`PASS web-${app}: database readiness and correct Nginx upstream${useAI?' + authenticated AI':''}`);
  }
  if(lab)compose(['exec','-T','web-admin','node','/app/scripts/ci/check-docker-container-gateway.mjs'],env,60000);
}
async function main(){
  if(flags.some(f=>!['--lab','--gateway','--ai','--cloud'].includes(f)))throw Error('Unknown option');
  if (action === 'up') {
    assertLocalDocker();
    if(lab)run(process.execPath,[resolve(root,'scripts/three-tier-docker.mjs'),'up'],{},1200000);
    const env=await selectedEnv();
    if(useAI)retireLegacyServices(['ai-assist']);
    compose(['config','-q'],env,30000);
    if(useAI)compose(['up','-d','--build','--wait','--wait-timeout','240','ai-assist'],env,900000);
    compose(['up','-d','--build','--wait','--wait-timeout','240','web-admin','web-manager','web-client','web-shipper','nginx'],env,1800000);
    await checkWeb(env);
    console.log('PASS: all web containers ready; business provider Supabase. '+(gateway?'Use admin/manager/shipper/client.localhost:8080.':'Use localhost:3100/3101/3102/3103.'));
  } else if(action==='check') {
    assertLocalDocker(); await checkWeb(await selectedEnv());
  } else if(action==='down') {
    assertLocalDocker();
    // Stop known web containers without requiring a running DB or credentials.
    const rows=docker(['ps','--filter','label=com.docker.compose.project=greenplus-services','--format','{{.Names}}'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split(/\r?\n/);
    const names=rows.filter(n=>/^greenplus-services-(web-admin|web-manager|web-client|web-shipper|nginx)-1$/.test(n));
    if(names.length)docker(['stop',...names]);
  } else { console.log('Usage: node scripts/three-tier-app-stack.mjs up|check|down [--lab] [--gateway] [--ai] [--cloud]'); if(action!=='help')process.exitCode=2; }
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))main().catch(error=>{console.error(`Docker web stack: ${error.message}`);process.exitCode=1;});
