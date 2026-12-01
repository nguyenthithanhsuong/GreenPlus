export type TraceBatch={store_id:string|null,batch_id:string,product_id:string,supplier_id:string,harvest_date:string,expire_date:string};
export function traceChecksum(batch:TraceBatch):string;
export function createTraceQr(batch:TraceBatch):string;
export function verifyTraceQr(batch:TraceBatch,checksum:string|null,version:string|null):'verified'|'invalid'|'legacy_unverified';
