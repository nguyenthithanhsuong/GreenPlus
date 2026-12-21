import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildCanonicalServiceSpecs } from './docker-inspect.mjs';
import { dynamicTarget, UUID } from '../docker/three-tier/canonical/contract.mjs';

const execute = promisify(execFile);
const project = 'greenplus-three-tier';
const portalNames = ['web-admin', 'web-manager', 'web-shipper', 'web-client'];
const fields = [
  '.Names', '.State', '.Status', '.Ports',
  '(.Label "com.docker.compose.project")', '(.Label "com.docker.compose.service")',
  '(.Label "com.greenplus.canonical-tenant")', '(.Label "com.greenplus.canonical-kind")',
];
const format = '[' + fields.map(field => '{{json ' + field + '}}').join(',') + ']';

function inventoryRow(spec, owned, named) {
  const specName = spec.name ?? `${spec.project}-${spec.service}-1`;
  const candidates = owned.get(spec.key) ?? [];
  const row = candidates[0];
  let state = 'missing';
  if (candidates.length > 1) state = 'ambiguous';
  else if (!row && named.has(specName)) state = 'foreign';
  else if (row) state = row.state;
  const trusted = candidates.length === 1;
  return {
    service: spec.service,
    project: spec.project,
    name: trusted ? row.name : null,
    state,
    health: trusted ? row.status.match(/\((healthy|unhealthy|health: starting)\)/)?.[1] ?? null : null,
    publishedPorts: trusted ? [...new Set([...row.ports.matchAll(/:(\d+)(?:-\d+)?->/g)].map(match => Number(match[1])))] : [],
    dependencies: spec.dependsOn ?? [],
    storeId: spec.storeId ?? null,
  };
}

export async function canonicalInfrastructure(tenants, run = execute) {
  const fixed = buildCanonicalServiceSpecs().flat().map(spec => ({
    ...spec, key: `${spec.project}/${spec.service}`,
  }));
  for (const service of portalNames) {
    fixed.push({ project: 'greenplus-services', service, key: `greenplus-services/${service}` });
  }
  const dynamic = tenants.flatMap(({ storeId, tier, assignmentKind }) => {
    if (assignmentKind !== 'dynamic' || !UUID.test(storeId) || !['pro', 'enterprise'].includes(tier)) return [];
    const { service, rest } = dynamicTarget(storeId, tier);
    const specs = [{ name: rest, kind: 'rest', dependsOn: [service] }];
    if (tier === 'enterprise') specs.unshift({ name: service, kind: 'db' });
    return specs.map(({ name, kind, dependsOn }) => ({
      project, storeId, service: name, name, key: `${project}/${storeId}/${kind}/${name}`, dependsOn,
    }));
  });
  const opts = { timeout: 5000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
  const { stdout } = await run('docker', ['container', 'ls', '--all', '--format', format], opts);
  const owned = new Map();
  const named = new Set();
  for (const line of stdout.trim().split(/\r?\n/).filter(Boolean)) {
    const [name, state, status, ports, owner, service, tenant, kind] = JSON.parse(line);
    named.add(name);
    const key = tenant ? `${owner}/${tenant}/${kind}/${name}` : `${owner}/${service}`;
    const candidates = owned.get(key) ?? [];
    candidates.push({ name, state, status, ports });
    owned.set(key, candidates);
  }
  return [...fixed, ...dynamic].map(spec => inventoryRow(spec, owned, named));
}

// Snapshot only for running, uniquely-owned containers from the inventory; no caller-supplied names.
export async function canonicalResourceSnapshot(services,run=execute) {
  const names=services.filter(s=>s.state==='running'&&typeof s.name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(s.name)).map(s=>s.name).slice(0,40);
  if(!names.length)return [];
  const {stdout}=await run('docker',['stats','--no-stream','--format','{{json .}}',...names],{timeout:8000,maxBuffer:256*1024,windowsHide:true});
  const checkedAt=new Date().toISOString();
  return stdout.trim().split(/\r?\n/).filter(Boolean).flatMap(line=>{
    const row=JSON.parse(line);
    if(!names.includes(row.Name))return [];
    const percent=x=>typeof x==='string'&&/^\d+(?:\.\d+)?%$/.test(x)?Number(x.slice(0,-1)):null;
    const usage=typeof row.MemUsage==='string'&&/^\d+(?:\.\d+)?\s*(?:[kKMGTPE]i?B|B)\s*\/\s*\d+(?:\.\d+)?\s*(?:[kKMGTPE]i?B|B)$/.test(row.MemUsage)?row.MemUsage:null;
    const io=x=>typeof x==='string'&&/^\d+(?:\.\d+)?\s*(?:[kKMGTPE]i?B|B)\s*\/\s*\d+(?:\.\d+)?\s*(?:[kKMGTPE]i?B|B)$/.test(x)?x:null;
    return [{networkIO:io(row.NetIO),blockIO:io(row.BlockIO),pids:/^\d+$/.test(String(row.PIDs))?Number(row.PIDs):null,service:services.find(s=>s.name===row.Name)?.service,cpuPercent:percent(row.CPUPerc),memoryPercent:percent(row.MemPerc),memoryUsage:usage,checkedAt}];
  });
}
