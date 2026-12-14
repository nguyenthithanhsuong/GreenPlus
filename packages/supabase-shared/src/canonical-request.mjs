/** Explicit server-side route inputs; no credentials from body, no implicit tenant. */
import { cookieToken } from './account-security.mjs';
import { createCanonicalBusinessClient } from './canonical-client.mjs';
import { failure, uuid } from './business-api.mjs';
const names = Object.freeze({client:'gp_customer_auth',shipper:'gp_shipper_session',admin:'gp_admin_auth'});
export function canonicalSession(request,portal) {
  if (!Object.hasOwn(names,portal)) throw failure('FORBIDDEN',403);
  const auth = request.headers.get('authorization') ?? '';
  // Client authentication supports bearer; Shipper/Admin authenticate the cookie.
  const value=portal==='client'&&auth.toLowerCase().startsWith('bearer ')?auth.slice(7).trim():cookieToken(request,names[portal]);
  if(typeof value!=='string'||value.length>4096||!/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))throw failure('UNAUTHORIZED',401);
  return value;
}
export function canonicalAction(request,portal,storeId,{env=process.env,fetcher=fetch}={}) {
  return createCanonicalBusinessClient({session:canonicalSession(request,portal),storeId:uuid(storeId),portal,env,fetcher});
}
