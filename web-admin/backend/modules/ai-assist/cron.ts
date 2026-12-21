import { aiDb } from "./db";
import { controlPlaneDb } from "../../core/identity-db";
import { selectBackend } from "../../../../packages/supabase-shared/src/backend-provider.mjs";
import { canonicalMaintenance } from "../../../../packages/supabase-shared/src/canonical-maintenance.mjs";
import { processAiJob } from "../../../../packages/ai-core/maintenance-worker.mjs";
import { AiError } from "./errors";

type Action = "seed"|"claim"|"finish"|"cleanup"|"retry";
async function rpc(action:Action,storeId:string,args:Record<string,unknown>={}) {
  if(selectBackend()==="docker-multitenant") return canonicalMaintenance(action,storeId,args);
  const names={seed:"gp_seed_ai_jobs",claim:"gp_claim_ai_job",finish:"gp_finish_ai_job",cleanup:"gp_cleanup_live_positions",retry:"gp_retry_ai_job"};
  const body:Record<string,unknown>={p_store:storeId};
  if(action==="finish") Object.assign(body,{p_job:args.jobId,p_lease:args.lease,p_result:args.result,p_failed:args.failed});
  if(action==="retry") body.p_job=args.jobId;
  const {data,error}=await aiDb().rpc(names[action],body);
  if(error) throw new AiError("Maintenance database operation failed",503);
  return data;
}

/** Small bounded round-robin batch; expired leases and backoff are persisted in the DB. */
export async function runAiMaintenance({jobsEnabled=true}={}) {
  const started=Date.now();
  const db=controlPlaneDb();
  const stores:{store_id:string;status:string}[]=[];
  // Explicit paging; do not silently drop a 31st store.
  for(let offset=0;;offset+=100){
    const {data,error}=await db.from("stores").select("store_id,status").order("store_id").range(offset,offset+99);
    if(error||!Array.isArray(data))throw new AiError("Cannot read maintenance stores",503);
    stores.push(...data);
    if(data.length<100)break;
    if(stores.length>=1000)throw new AiError("Maintenance store limit exceeded; partition scheduler",503);
  }
  if(!stores.length)return {ok:true,stores:0,processed:0,results:[]};
  const step=Math.min(4,stores.length);
  const start=(Math.floor(started/300_000)*step)%stores.length;
  const selected=Array.from({length:step},(_,index)=>stores[(start+index)%stores.length]);
  const results=await Promise.all(selected.map(async store=>{
    try{
      if(!jobsEnabled||store.status!=="active"){
        await rpc("cleanup",store.store_id);
        return {storeId:store.store_id,ok:true,status:"cleanup"};
      }
      await rpc("seed",store.store_id);
      const result=await processAiJob(store.store_id,(action,id,args)=>rpc(action,id,args));
      const status=result && typeof result==="object" && "status" in result ? String(result.status) : "invalid";
      return {storeId:store.store_id,ok:["idle","skipped","succeeded"].includes(status),status};
    }catch{
      return {storeId:store.store_id,ok:false,status:"unavailable"};
    }
  }));
  return {ok:results.every(x=>x.ok),stores:stores.length,processed:results.length,results};
}
