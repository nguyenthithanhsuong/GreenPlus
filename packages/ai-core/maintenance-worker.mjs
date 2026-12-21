import { callAiService } from './ai-client.mjs';
import { validAiResponse } from './ai-response-contract.mjs';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const kinds = new Set(['forecast','promotion','complaints']);

/** Execute a single durable lease. A failed/expired lease never publishes unaudited results. */
export async function processAiJob(storeId, rpc, { evaluate = callAiService } = {}) {
  if (!uuid(storeId)) throw Error('Invalid maintenance store');
  const job = await rpc('claim', storeId, {});
  if (job === null) return {status:'idle'};
  if (job?.skipped === true) return {status:'skipped'};
  if (!uuid(job?.id) || !uuid(job?.lease) || !kinds.has(job?.kind) ||
      !job.payload || job.payload.store_id !== storeId) throw Error('Invalid maintenance lease');
  const args = { jobId:job.id, lease:job.lease };
  let result;
  try {
    result = await evaluate(job.kind, job.payload, {timeoutMs:10_000});
    if (!validAiResponse(job.kind,result,job.payload) || !['serverless','fastapi'].includes(result.runtime))
      throw Error('Invalid AI job result');
  } catch {
    return await rpc('finish',storeId,{...args,failed:true,result:null});
  }
  // If completion transport fails, do NOT assume failure or retry blindly.
  // The DB transaction may have committed; next claim will recover only expired leases.
  return await rpc('finish',storeId,{...args,failed:false,result});
}
