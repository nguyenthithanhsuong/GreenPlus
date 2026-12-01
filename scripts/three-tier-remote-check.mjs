import {dockerGatewayConfiguration,fetchDockerGateway} from '../web-admin/backend/core/docker-gateway.mjs';
try {
 const cfg=dockerGatewayConfiguration();
 if(!cfg.configured||cfg.mode!=='remote')throw new Error('Remote configuration is not enabled or invalid');
 // No credentials: Access must reject, regardless of gateway health.
 const unauthed=await fetch(new URL('/ready',cfg.url),{redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(![302,303,307,308,401,403].includes(unauthed.status))throw new Error('Cloudflare Access denial was not observed');
 const ready=await fetchDockerGateway('/ready');
 if(!ready.ok||ready.data?.status!=='ready')throw new Error('Gateway not ready');
 const stores=await fetchDockerGateway('/stores');
 if(!stores.ok||!Array.isArray(stores.data?.items)||!stores.data.items.length)throw new Error('Catalog unavailable');
 const covered=new Set();
 for(const row of stores.data.items){
  if(covered.has(row.tier))continue;
  if(!['regular','pro','enterprise'].includes(row.tier)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(row.store_id))throw new Error('Invalid catalog row');
  const products=await fetchDockerGateway(`/stores/${row.store_id}/products`);
  if(!products.ok||products.data?.tenant?.store_id!==row.store_id||!Array.isArray(products.data?.products)||products.data.products.some(p=>p.store_id!==row.store_id))throw new Error('Tenant route or ownership failed');
  covered.add(row.tier);
 }
 if(covered.size!==3)throw new Error('Incomplete demo: create at least one active store per tier');
 console.log('PASS: unauthenticated Access denied; HTTPS gateway ready; catalog and all three tier product reads verified.');
} catch(e){console.error('BLOCKED:',e.message);process.exitCode=1;}
