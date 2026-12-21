import { canonicalGatewayBase, selectBackend } from './backend-provider.mjs';
import { canonicalBridgeHeaders } from './canonical-client.mjs';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export async function canonicalMaintenance(action,storeId,args={},env=process.env,fetcher=fetch) {
  if(selectBackend(env)!=='docker-multitenant' || !['seed','claim','finish','cleanup','retry'].includes(action) ||
     !uuid(storeId) || !/^[a-f0-9]{64}$/.test(env.GREENPLUS_CANONICAL_IDENTITY_KEY??''))
    throw Error('Invalid canonical maintenance scope');
  const response=await fetcher(canonicalGatewayBase(env)+`/v1/control/maintenance/${storeId}/${action}`,{
    method:'POST',headers:{'Content-Type':'application/json','x-greenplus-identity-key':env.GREENPLUS_CANONICAL_IDENTITY_KEY,
      ...canonicalBridgeHeaders(env)},body:JSON.stringify(args),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)
  });
  if(!response.ok) throw Error('Maintenance operation rejected');
  return response.json();
}
