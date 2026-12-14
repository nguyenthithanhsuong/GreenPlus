export function canonicalSession(request:Request,portal:'admin'|'client'|'shipper'):string;
export function canonicalAction(request:Request,portal:'client'|'shipper',storeId:unknown,options?:{env?:Record<string,string|undefined>;fetcher?:typeof fetch}):(action:'checkout'|'delivery-read'|'shipper-availability'|'delivery-publish',payload:unknown)=>Promise<unknown>;
