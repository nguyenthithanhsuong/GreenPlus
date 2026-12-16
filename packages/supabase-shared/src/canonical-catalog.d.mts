export function catalogPayload(table:'products'|'categories',method:string,input:unknown):Record<string,unknown>;
export function catalogList(call:(table:'products'|'categories',options:{query:Record<string,string>})=>Promise<unknown>,table:'products'|'categories',storeId:string):Promise<Record<string,unknown>[]>;
export function canonicalCatalogRoute(request:Request,table:'products'|'categories',options?:{id?:string;storeId?:string|null;env?:Record<string,string|undefined>;fetcher?:typeof fetch}):Promise<Response>;
