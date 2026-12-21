// Local-demo policy for the verified public catalog data path only.
// Fixed per-tenant windows; not a distributed quota or a whole-app DoS defense.
export function createCatalogPressure({rpm=0, now=Date.now, capacity=500}={}){
  if(!Number.isInteger(rpm)||rpm<0||rpm>1200)throw Error('Invalid demo catalog RPM');
  const windows=new Map(), interval=60_000, retention=180_000;
  function prune(t){for(const [id,w] of windows)if(t-w.start>=retention)windows.delete(id);}
  function admit(storeId, databaseKey){
    const t=now(); prune(t);
    let w=windows.get(storeId);
    if(!w||t-w.start>=interval){
      if(!w&&windows.size>=capacity)return {allowed:rpm===0,retryAfter:60,finish(){}};
      w={storeId,databaseKey,start:t,accepted:0,rejected:0,failures:0,durations:[]};
      windows.set(storeId,w);
    }
    if(rpm&&w.accepted>=rpm){
      w.rejected++;
      return {allowed:false,retryAfter:Math.max(1,Math.ceil((w.start+interval-t)/1000)),finish(){}};
    }
    w.accepted++;
    let finished=false;
    return {allowed:true,finish(status){
      if(finished)return;finished=true;
      if(status>=500)w.failures++;
      if(w.durations.length<1200)w.durations.push(Math.max(0,now()-t));
    }};
  }
  function snapshot(){
    const t=now();prune(t);
    return {scope:'public-catalog',limitPerMinute:rpm,windowSeconds:60,checkedAt:new Date(t).toISOString(),
      tenants:[...windows.values()].map(w=>{
        const sorted=[...w.durations].sort((a,b)=>a-b);
        return {storeId:w.storeId,databaseKey:w.databaseKey,accepted:w.accepted,rejected:w.rejected,failures:w.failures,
          p95Ms:sorted.length?sorted[Math.ceil(sorted.length*.95)-1]:null,samples:sorted.length,
          windowStartedAt:new Date(w.start).toISOString(),windowActive:t-w.start<interval,
          pressureWarning:w.rejected>0&&t-w.start<interval};
      })};
  }
  return {admit,snapshot};
}
