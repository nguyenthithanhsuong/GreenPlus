export function eventId(store:string,cursor:{after_tx:string;after_id:string}):string;
export function resumeCursor(store:string,id:string|null):{after_tx:string;after_id:string}|null;
export function multiEventId(cursors:Map<string,{after_tx:string;after_id:string}>):string;
export function resumeMultiCursor(store:string,id:string|null):{after_tx:string;after_id:string}|null;
export function canonicalEventStream(config:{request:Request;storeId:string;read:(query:Record<string,string>)=>Promise<unknown>;pollMs?:number;durationMs?:number;clock?:()=>number}):Promise<Response>;
export function canonicalMultiEventStream(config:{request:Request;stores:Array<{storeId:string;read:(query:Record<string,string>)=>Promise<unknown>}>;pollMs?:number;durationMs?:number;clock?:()=>number}):Promise<Response>;
