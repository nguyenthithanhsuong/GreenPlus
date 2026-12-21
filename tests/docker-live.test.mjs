import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractTunnel, tunnelOrigin, hostedUrls, safePort, existingContainer } from '../scripts/docker-live.mjs';
const url='https://demo-green.trycloudflare.com';

test('extract real Quick Tunnel URL from output, construct matching Vercel URLs',()=>{
  assert.equal(extractTunnel('INF | '+url+' |'),url);
  assert.equal(extractTunnel('INF waiting for connector'),null);
  assert.equal(extractTunnel(url+'.evil.example'),null);
  assert.deepEqual(hostedUrls(url),{
    GREENPLUS_CANONICAL_GATEWAY_URL:url+'/gateway',
    GREENPLUS_PROVISIONER_URL:url+'/orchestrator/v1/provision',
    GREENPLUS_STORAGE_INTERNAL_URL:url+'/storage',
    GREENPLUS_STORAGE_PUBLIC_ORIGIN:url+'/storage',
    GREENPLUS_AI_SERVICE_URL:url+'/ai'
  });
});
test('reject insecure or deceptive URLs before sending identity headers',()=>{
  for(const value of ['http://demo.trycloudflare.com','https://demo.trycloudflare.com.evil.example','https://user@demo.trycloudflare.com','https://demo.trycloudflare.com:444','https://demo.trycloudflare.com/admin','https://demo.trycloudflare.com?key=x','https://127.0.0.1'])assert.throws(()=>tunnelOrigin(value));
  assert.equal(tunnelOrigin(url+'/'),url);
});
test('validate only owned fixed Docker containers; do not accept foreign labels',()=>{
  const project='greenplus-three-tier', service='canonical-gateway';
  const labels={'com.docker.compose.project':project,'com.docker.compose.service':service};
  assert.equal(existingContainer(project,service,{labels,running:true}),true);
  assert.equal(existingContainer(project,service,{labels,running:false}),false);
  assert.throws(()=>existingContainer(project,service,{labels:{...labels,'com.docker.compose.project':'other'},running:true}));
  assert.throws(()=>existingContainer(project,'storage',{labels,running:true}));
});
test('port validation and npm alias',()=>{
  assert.equal(safePort(undefined,4280),4280);
  for(const p of ['0','443','65536','abc','4200.5'])assert.throws(()=>safePort(p,4280));
  assert.equal(JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).scripts['docker:live'],'node scripts/docker-live.mjs');
});
