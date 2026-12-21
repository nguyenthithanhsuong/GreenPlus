/** Tenant-scoped SSE with bounded batches, reconnect cursor and fresh authorization. */
import { setTimeout as sleep } from 'node:timers/promises';
import { uuid } from './business-api.mjs';
import { eventCursor,validateEvents,validateEventHead } from '../../../docker/three-tier/canonical/realtime.mjs';
function checkedCursor(value) {return validateEventHead(value).cursor;}
export function eventId(store,cursor) { uuid(store); const c=checkedCursor(cursor);return `${store}:${c.after_tx}:${c.after_id}`; }
export function resumeCursor(store,id) {
  uuid(store);
  if(!id)return null;
  const parts=id.split(':');
  if(parts.length!==3||parts[0]!==store)return null;
  return checkedCursor({after_tx:parts[1],after_id:parts[2]});
}
const encode=new TextEncoder();
function frame(name,data,id){return `id: ${id}\nevent: ${name}\ndata: ${JSON.stringify(data)}\n\n`;}
function compare(a,b){const tx=BigInt(a.after_tx)-BigInt(b.after_tx);return tx===0n?BigInt(a.after_id)-BigInt(b.after_id):tx;}
const MULTI_PREFIX='m1.',MAX_MULTI_STORES=50;
export function multiEventId(cursors){const o={};for(const [s,c] of cursors){uuid(s);const v=checkedCursor(c);o[s]=`${v.after_tx}:${v.after_id}`;}return MULTI_PREFIX+Buffer.from(JSON.stringify(o)).toString('base64url');}
export function resumeMultiCursor(store,id){
  uuid(store);
  if(typeof id!=='string'||!id.startsWith(MULTI_PREFIX)||id.length>16384)return null;
  try{const o=JSON.parse(Buffer.from(id.slice(MULTI_PREFIX.length),'base64url').toString('utf8'));const raw=o?.[store];if(typeof raw!=='string')return null;const p=raw.split(':');if(p.length!==2)return null;return checkedCursor({after_tx:p[0],after_id:p[1]});}catch{return null;}
}
/** Several authorized tenant outboxes multiplexed into one SSE response (e.g. a
 * platform Admin without a selected store). Every store is read through its own
 * session-checked gateway call; any denial or failure closes the stream. */
export async function canonicalMultiEventStream({request,stores,pollMs=5000,durationMs=(process.env.VERCEL==='1'?20000:50000),clock=Date.now}) {
  if(!Array.isArray(stores)||stores.length<1||stores.length>MAX_MULTI_STORES)throw Object.assign(Error('Invalid store set'),{status:stores?.length>MAX_MULTI_STORES?503:400});
  const ids=new Set();for(const s of stores){uuid(s.storeId);if(ids.has(s.storeId)||typeof s.read!=='function')throw Object.assign(Error('Invalid store set'),{status:400});ids.add(s.storeId);}
  const last=request.headers.get('last-event-id');
  const cursors=new Map();
  for(const s of stores){const head=validateEventHead((await s.read({head:'1'})).cursor).cursor;let c=resumeMultiCursor(s.storeId,last)??head;if(compare(c,head)>0n)c=head;cursors.set(s.storeId,c);}
  const stop=new AbortController(),abort=()=>stop.abort();
  if(request.signal.aborted)abort();else request.signal.addEventListener('abort',abort,{once:true});
  const started=clock();let first=true;
  const clean=()=>{request.signal.removeEventListener('abort',abort);abort();};
  const stream=new ReadableStream({async pull(controller){
    try{
      if(first){first=false;controller.enqueue(encode.encode(frame('checkpoint',{},multiEventId(cursors))));return;}
      if(stop.signal.aborted||clock()-started>=durationMs){clean();controller.close();return;}
      await sleep(pollMs,undefined,{signal:stop.signal});
      if(clock()-started>=durationMs){clean();controller.close();return;}
      let data='';
      for(const s of stores){
        const cursor=cursors.get(s.storeId);
        const page=await s.read({...cursor,limit:'100'});
        const validated=validateEvents(page.items,s.storeId,eventCursor(new URLSearchParams({...cursor,limit:'100'})));
        const next=checkedCursor(page.cursor);
        if(compare(next,validated.cursor)<0n)throw Error('Event cursor regression');
        for(const item of validated.items){
          cursors.set(s.storeId,{after_tx:item.transaction_id,after_id:item.event_id});
          data+=frame('activity',{action:item.operation,entity:item.entity,createdAt:item.occurred_at},multiEventId(cursors));
        }
        cursors.set(s.storeId,next);
      }
      if(stop.signal.aborted){clean();controller.close();return;}
      data+=frame('checkpoint',{},multiEventId(cursors));
      controller.enqueue(encode.encode(data));
    }catch{clean();try{controller.close();}catch{/* already cancelled */}}
  },cancel(){clean();}});
  return new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-cache, no-transform','X-Accel-Buffering':'no'}});
}
export async function canonicalEventStream({request,storeId,read,pollMs=2500,durationMs=(process.env.VERCEL==='1'?20000:50000),clock=Date.now}) {
  // Head is always checked, even on reconnect: revoked membership must not get
  // a successful connection. Do not replay old rows on a fresh subscription.
  const head=validateEventHead((await read({head:'1'})).cursor).cursor;
  let cursor=resumeCursor(storeId,request.headers.get('last-event-id'))??head;
  if(compare(cursor,head)>0n)cursor=head;
  const stop=new AbortController(),abort=()=>stop.abort();
  if(request.signal.aborted)abort();else request.signal.addEventListener('abort',abort,{once:true});
  const started=clock();let first=true;
  const clean=()=>{request.signal.removeEventListener('abort',abort);abort();};
  const stream=new ReadableStream({async pull(controller){
    try{
      if(first){first=false;controller.enqueue(encode.encode(frame('checkpoint',{},eventId(storeId,cursor))));return;}
      if(stop.signal.aborted||clock()-started>=durationMs){clean();controller.close();return;}
      await sleep(pollMs,undefined,{signal:stop.signal});
      if(clock()-started>=durationMs){clean();controller.close();return;}
      const page=await read({...cursor,limit:'100'}); // Gateway revalidates session and grants on every read.
      const validated=validateEvents(page.items,storeId,eventCursor(new URLSearchParams({...cursor,limit:'100'})));
      const next=checkedCursor(page.cursor);
      if(compare(next,validated.cursor)<0n)throw Error('Event cursor regression');
      if(stop.signal.aborted){clean();controller.close();return;}
      let data='';
      for(const item of validated.items){
        // Only metadata; don't expose IDs, row content, or tenant secrets.
        const id=eventId(storeId,{after_tx:item.transaction_id,after_id:item.event_id});
        data+=frame('activity',{action:item.operation,entity:item.entity,createdAt:item.occurred_at},id);
      }
      cursor=next;data+=frame('checkpoint',{},eventId(storeId,cursor));
      controller.enqueue(encode.encode(data));
    }catch{clean();try{controller.close();}catch{/* already cancelled */}}
  },cancel(){clean();}});
  return new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-cache, no-transform','X-Accel-Buffering':'no'}});
}
