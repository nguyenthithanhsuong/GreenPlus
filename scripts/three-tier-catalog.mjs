import {readFileSync} from 'node:fs';
const [command='help',id,extra]=process.argv.slice(2);
const transitions={suspend:['ACTIVE','SUSPENDED'],resume:['SUSPENDED','ACTIVE'],offboard:['SUSPENDED','OFFBOARDED']};
if(command==='help'){console.log('Usage: node scripts/three-tier-catalog.mjs list|versions|suspend UUID|resume UUID|offboard UUID --retain-data');process.exit(0);}
try {
 const raw=readFileSync(new URL('../docker/three-tier/.env',import.meta.url),'utf8');
 const keys=[...raw.matchAll(/^DEMO_GATEWAY_KEY=([^\r\n]+)$/gm)];
 if(keys.length!==1||keys[0][1].trim().length<32)throw new Error('Missing gateway key');
 const headers={'x-demo-gateway-key':keys[0][1].trim(),'Content-Type':'application/json'};
 let path='/catalog/tenants', options={headers,signal:AbortSignal.timeout(10000),redirect:'error'};
 if(command==='list'||command==='versions'){if(command==='versions')path='/catalog/versions';if(id||extra)throw new Error('Unexpected arguments');}
 else {
  if(!Object.hasOwn(transitions,command)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(id??''))throw new Error('Invalid command or UUID');
  if(command==='offboard'&&extra!=='--retain-data')throw new Error('Offboarding requires --retain-data');
  if(command!=='offboard'&&extra)throw new Error('Unexpected arguments');
  const [expected,next]=transitions[command];path+=`/${id}/state`;options={...options,method:'POST',body:JSON.stringify({expected,next})};
 }
 const r=await fetch('http://127.0.0.1:4100'+path,options);
 if(!r.ok)throw new Error(`Catalog request failed: HTTP ${r.status}`);
 const data=await r.json();console.table(['list','versions'].includes(command)?data.items:[data]);
} catch(e){console.error(e.message);process.exitCode=1;}
