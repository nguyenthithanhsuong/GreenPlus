type Action = 'claim'|'finish';
export type MaintenanceRpc = (action:Action,storeId:string,args:Record<string,unknown>)=>Promise<unknown>;
export function processAiJob(storeId:string,rpc:MaintenanceRpc,options?:{
 evaluate?:(kind:"forecast"|"promotion"|"complaints",payload:Record<string,unknown>,options:{timeoutMs:number})=>Promise<Record<string,unknown>>
}):Promise<unknown>;
