/** Keep the manager's thin App Router entries synchronized with shared staff code. */
import {readdirSync,readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,relative,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=resolve(root,'web-admin/src/app'), target=resolve(root,'web-manager/src/app');
const write=process.argv.includes('--write');
const excludedPage=/^(?:backend|help|roles|system|settings\/stores|settings\/tenant-demo|ai\/docker-preview)(?:\/|$)/;
const excludedApi=/^(?:shipper|tenant-demo|platform|ai\/(?:docker-preview|health|cron)|settings\/storage-mode|stores\/\[storeId\]\/provision)(?:\/|$)/;
function walk(dir){
 return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(dir,e.name)):[resolve(dir,e.name)]);
}
let errors=0,count=0;
const expected=new Set();
for(const file of walk(source)){
 const rel=relative(source,file).split(sep).join('/');
 const isPage=rel.endsWith('page.tsx'),isApi=rel.startsWith('api/')&&rel.endsWith('/route.ts');
 if(!isPage&&!isApi)continue;
 if(isPage&&(rel==='page.tsx'||excludedPage.test(rel)))continue;
 if(isApi&&(/^(?:api\/(?:health|ready)\/route\.ts)$/.test(rel)||excludedApi.test(rel.slice(4))))continue;
 const out=resolve(target,rel);
 expected.add(out);
 const spec=relative(dirname(out),file).split(sep).join('/').replace(/\.tsx?$/,'');
 const path=spec.startsWith('.')?spec:'./'+spec;
 let result='// Shared staff implementation in web-admin.\n';
 if(isPage)result+=`export { default } from "${path}";\n`;
 else {
  const content=readFileSync(file,'utf8');
  const methods=[...new Set([...content.matchAll(/export\s+(?:async\s+function|function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map(m=>m[1]))].sort();
  if(!methods.length){console.error('Cannot detect HTTP exports:',rel);errors++;continue;}
  result+=`export { ${methods.join(', ')} } from "${path}";\nexport const runtime = "nodejs";\nexport const dynamic = "force-dynamic";\n`;
 }
 count++;
 if(write){mkdirSync(dirname(out),{recursive:true});writeFileSync(out,result);}
 else if(!existsSync(out)||readFileSync(out,'utf8')!==result){console.error('Out of sync:',rel);errors++;}
}
for(const file of walk(target)){
 const rel=relative(target,file).split(sep).join('/');
 if(!/(?:^|\/)(?:page\.tsx|route\.ts)$/.test(rel)||rel==='page.tsx'||expected.has(file))continue;
 if(readFileSync(file,'utf8').startsWith('// Shared staff implementation')){
  console.error('Stale manager entry:',rel);errors++;
 }
}
if(errors){console.error('Run npm run manager:sync and review the changes.');process.exitCode=1;}
else console.log(`PASS: ${count} manager route entries synchronized.`);
