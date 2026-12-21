export function canonicalMaintenance(action:'seed'|'claim'|'finish'|'cleanup'|'retry',storeId:string,
 args?:Record<string,unknown>,env?:Record<string,string|undefined>,fetcher?:typeof fetch):Promise<unknown>;
