import type { createCanonicalBusinessClient } from './canonical-client.mjs';

export function canonicalSession(request:Request,portal:'admin'|'client'|'shipper'):string;
export function canonicalAction(request:Request,portal:'client'|'shipper'|'admin',storeId:unknown,options?:{env?:Record<string,string|undefined>;fetcher?:typeof fetch}):ReturnType<typeof createCanonicalBusinessClient>;
