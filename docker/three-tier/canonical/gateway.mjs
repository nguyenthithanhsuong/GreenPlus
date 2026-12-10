/** Canonical operator data plane plus a restricted server-side Admin session pilot. No public browser credentials. */
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { canonicalRoute, READ_TABLES, WRITE_TABLES, TARGETS, UUID } from './contract.mjs';
import { identityJwt,identityRequest,canonicalActor } from './identity.mjs';
import { BUSINESS_OPS,BUSINESS_ROLE,businessPayload } from './business.mjs';
import { quoteShipping } from '../../../packages/location/shipping-fee.mjs';
import { eventCursor,validateEvents,validateEventHead,eventEntities } from './realtime.mjs';
import { createTenantPostgrestAdapter } from '../../../packages/tenant-routing/postgrest-adapter.mjs';
import { validateTenantWrite } from '../../../packages/tenant-routing/tenant-schema.mjs';
const CATALOG='http://canonical-catalog-rest:3000/';
const validSecret=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
export function canonicalJwt(route,write,secret,now=Math.floor(Date.now()/1000)){
  if(!validSecret(secret))throw Error('Invalid canonical JWT secret');
  const input=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:write?'greenplus_canonical_write':'greenplus_canonical_read',aud:'greenplus-canonical',iat:now,exp:now+30,store_id:route.storeId,schema:route.schema,database_key:route.databaseKey});
  return input+'.'+createHmac('sha256',secret).update(input).digest('base64url');
}
export function businessJwt(route,actor,portal,secret,now=Math.floor(Date.now()/1000)){
 if(!validSecret(secret)||!UUID.test(actor.userId)||actor.storeId!==route.storeId)throw Error('Invalid business identity');
 const input=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:BUSINESS_ROLE,aud:'greenplus-canonical',iat:now,exp:now+30,store_id:route.storeId,schema:route.schema,database_key:route.databaseKey,user_id:actor.userId,portal});
 return input+'.'+createHmac('sha256',secret).update(input).digest('base64url');
}
function authorized(supplied,secret){return validSecret(supplied)&&timingSafeEqual(Buffer.from(supplied),Buffer.from(secret));}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function body(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>65536)throw Error('body too large');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function request(fetcher,url,init={}){const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('upstream unavailable');return r.json();}
export function createCanonicalGateway({key,jwtSecret,identityKey,identitySecret,fetcher=fetch}){
  if(!validSecret(key)||!validSecret(jwtSecret)||key===jwtSecret)throw Error('Configure independent canonical gateway and JWT secrets');
  if((identityKey||identitySecret)&&(!validSecret(identityKey)||!validSecret(identitySecret)||new Set([key,jwtSecret,identityKey,identitySecret]).size!==4))throw Error('Independent identity credentials required');
  return createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'live',applicationParity:false});
      if(url.pathname.startsWith('/v1/identity/')){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        let op;try{op=identityRequest(url.pathname,req.method);}catch{return json(res,405,{error:'Unsupported identity operation'});}
        if(url.search.length>8192)return json(res,400,{error:'Query too large'});
        const headers={Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control','Content-Profile':'gp_control'};
        for(const h of ['accept','prefer','range','range-unit'])if(typeof req.headers[h]==='string')headers[h]=req.headers[h];
        let payload;if(['POST','PATCH'].includes(op.method)){try{payload=JSON.stringify(await body(req));}catch{return json(res,400,{error:'Invalid payload'});}headers['Content-Type']='application/json';}
        const r=await fetcher('http://canonical-identity-rest:3000/'+op.path+url.search,{method:op.method,headers,body:payload,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!r.ok)return json(res,r.status>=500?503:r.status,{message:'Identity operation rejected',code:'IDENTITY_REJECTED'});
        const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};for(const h of ['content-type','content-range','preference-applied'])if(r.headers.has(h))out[h]=r.headers.get(h);
        const bytes=op.method==='HEAD'||r.status===204?Buffer.alloc(0):Buffer.from(await r.arrayBuffer());if(bytes.length>4*1024*1024)return json(res,503,{error:'Identity response too large'});res.writeHead(r.status,out);return res.end(bytes);
      }
      const businessRoute=/^\/v1\/app\/tenants\/([0-9a-f-]{36})\/actions\/([a-z-]+)$/.exec(url.pathname);
      if(businessRoute){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        const [,store,op]=businessRoute,policy=BUSINESS_OPS[op];
        if(!UUID.test(store)||!Object.hasOwn(BUSINESS_OPS,op)||req.method!=='POST'||url.search||req.headers['x-greenplus-portal']!==policy.portal)return json(res,405,{error:'Unsupported business action'});
        let payload;try{payload=businessPayload(op,await body(req));}catch{return json(res,400,{error:'Invalid business payload'});}
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        let actor;try{actor=await canonicalActor({token:req.headers['x-greenplus-session'],portal:policy.portal,storeId:store,permission:policy.permission,lookup});if(policy.portal==='shipper'&&actor.role!=='shipper')throw Error('Shipper write requires shipper role');}catch{return json(res,403,{error:'Session or permission denied'});}
        const records=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${store}&status=eq.ACTIVE&select=store_id,tier,slot,status&limit=2`);
        if(!Array.isArray(records)||records.length!==1)return json(res,404,{error:'Tenant not active'});
        const route=canonicalRoute(records[0],store);
        const rpc=(name,data)=>request(fetcher,route.url+'rpc/'+name,{method:'POST',headers:{Authorization:`Bearer ${businessJwt(route,actor,policy.portal,jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema},body:JSON.stringify(data)});
        if(op==='checkout'){
          // Only a centrally owned saved address is accepted; the gateway, not the caller, calculates the fee.
          const rows=await lookup('gp_customer_addresses',{select:'id,user_id,address,latitude,longitude',id:`eq.${payload.addressId}`,user_id:`eq.${actor.userId}`,limit:'2'});
          if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==payload.addressId||rows[0].user_id!==actor.userId)return json(res,403,{error:'Address not owned'});
          const a=rows[0],destination={latitude:Number(a.latitude),longitude:Number(a.longitude)};
          if(a.latitude===null||a.longitude===null||typeof a.address!=='string'||a.address.length<5||a.address.length>255)return json(res,400,{error:'Address unavailable'});
          const shipping=await rpc('gp_canonical_shipping',{});if(!shipping||typeof shipping!=='object'||Array.isArray(shipping))throw Error('Shipping configuration unavailable');
          let quote;try{quote=quoteShipping(shipping.config,shipping.latitude==null||shipping.longitude==null?null:{latitude:Number(shipping.latitude),longitude:Number(shipping.longitude)},destination);}catch{return json(res,422,{error:'Shipping quote unavailable'});}
          const {addressId,...rest}=payload;payload={...rest,p_address:a.address,p_fee:quote.fee,p_lat:destination.latitude,p_lon:destination.longitude};
        }
        return json(res,200,await rpc(policy.rpc,payload));
      }
      // Separate session-scoped pilot; browser never receives either server credential.
      let allowedEvents=null;
      const appRoute=/^\/v1\/app\/tenants\/([0-9a-f-]{36})\/(products|categories|events)(?:\/([0-9a-f-]{36}))?$/.exec(url.pathname);
      if(url.pathname.startsWith('/v1/app/')){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        if(!appRoute||req.headers['x-greenplus-portal']!=='admin')return json(res,403,{error:'Unsupported application scope'});
        const [,store,table,id]=appRoute;
        if(!UUID.test(store)||id&&!UUID.test(id)||!['GET','POST','PATCH','DELETE'].includes(req.method)||table==='events'&&(id||req.method!=='GET'))return json(res,405,{error:'Unsupported application operation'});
        const permission=table==='events'?undefined:`${table}.${{GET:'read',POST:'create',PATCH:'update',DELETE:'delete'}[req.method]}`;
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        try{
          const actor=await canonicalActor({token:req.headers['x-greenplus-session'],portal:'admin',storeId:store,permission,lookup});
          if(table==='events'){
            const grants=actor.platform?[]:await lookup('role_permissions',{select:'permissions(key)',role_id:`eq.${actor.roleId}`,limit:'500'});
            if(!Array.isArray(grants))throw Error('Invalid grants');
            allowedEvents=eventEntities(actor,grants.flatMap(g=>(Array.isArray(g.permissions)?g.permissions:[g.permissions]).map(p=>p?.key)));
            if(!allowedEvents.length)throw Error('Event permission required');
          }
        }catch{return json(res,403,{error:'Session or permission denied'});}
        url.pathname=url.pathname.replace('/v1/app/','/v1/');
      }else if(!authorized(req.headers['x-greenplus-canonical-key'],key))return json(res,401,{error:'Unauthorized'});
      if(req.method==='GET'&&url.pathname==='/ready'){
        const rows=await request(fetcher,CATALOG+'tenant_registry?select=store_id&limit=0');
        if(!Array.isArray(rows))throw Error('invalid catalog');
        // Validate the actual REST/JWT/RLS wire path in every fixed scope, even when no tenant is bound.
        const probe='00000000-0000-4000-8000-000000000000';
        await Promise.all(Object.entries(TARGETS).flatMap(([databaseKey,t])=>t.schemas.map(async schema=>{
          const route={storeId:probe,databaseKey,schema};
          const endpoint=`http://${t.rest}:3000/stores?select=store_id&limit=0`;
          const result=await request(fetcher,endpoint,{headers:{Authorization:`Bearer ${canonicalJwt(route,false,jwtSecret)}`,'Accept-Profile':schema}});
          if(!Array.isArray(result)||result.length!==0)throw Error('Invalid scope readiness response');
          const denied=await fetcher(endpoint,{headers:{'Accept-Profile':schema},redirect:'error',signal:AbortSignal.timeout(8000)});
          if(![401,403,404].includes(denied.status))throw Error('Anonymous scope was not denied');
        })));
        return json(res,200,{status:'catalog-ready',scopes:5,applicationParity:false});
      }
      const match=/^\/v1\/tenants\/([0-9a-f-]{36})\/([a-z_]+)(?:\/([0-9a-f-]{36}))?$/i.exec(url.pathname);
      if(!match)return json(res,404,{error:'Unknown route'});
      const [,storeId,table,id]=match;
      const events=table==='events'&&!id;
      if(!UUID.test(storeId)||id&&!UUID.test(id)||!events&&!READ_TABLES.includes(table))return json(res,404,{error:'Unknown collection'});
      const write=req.method!=='GET';
      let cursor;
      const head=events&&url.search==='?head=1';
      if(events){if(write)return json(res,405,{error:'Operation not supported'});try{if(!head)cursor=eventCursor(url.searchParams);}catch{return json(res,400,{error:'Invalid event cursor'});}}
      if(!['GET','POST','PATCH','DELETE'].includes(req.method)||write&&!WRITE_TABLES.includes(table)||req.method==='POST'&&id||['PATCH','DELETE'].includes(req.method)&&!id)return json(res,405,{error:'Operation not supported'});
      const params=[...url.searchParams];
      if(!events&&(params.some(([k,v])=>write||id||!['limit','offset'].includes(k)||!/^\d+$/.test(v))||new Set(params.map(x=>x[0])).size!==params.length))return json(res,400,{error:'Invalid query'});
      const limit=Number(url.searchParams.get('limit')??100),offset=Number(url.searchParams.get('offset')??0);
      if(limit<1||limit>500||offset<0||offset>1000000)return json(res,400,{error:'Invalid pagination'});
      let payload;
      if(['POST','PATCH'].includes(req.method)){
        try{payload=await body(req);validateTenantWrite(table,payload,storeId,req.method==='POST');}catch{return json(res,400,{error:'Invalid payload'});}
      }
      const records=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${storeId}&status=eq.ACTIVE&select=store_id,tier,slot,status&limit=2`);
      if(!Array.isArray(records)||records.length!==1)return json(res,404,{error:'Tenant not active'});
      const route=canonicalRoute(records[0],storeId);
      const headers={Authorization:`Bearer ${canonicalJwt(route,write,jwtSecret)}`};
      const storeRows=await request(fetcher,`${route.url}stores?store_id=eq.${storeId}&status=eq.active&select=store_id,status&limit=2`,{headers:{...headers,'Accept-Profile':route.schema}});
      if(!Array.isArray(storeRows)||storeRows.length!==1||storeRows[0].store_id!==storeId||storeRows[0].status!=='active')return json(res,503,{error:'Canonical store unavailable'});
      if(events){
        const rows=await request(fetcher,`${route.url}rpc/${head?'gp_canonical_event_head':'gp_canonical_events'}`,{method:'POST',headers:{...headers,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema},body:JSON.stringify(head?{}:cursor)});
        const page=head?validateEventHead(rows):validateEvents(rows,storeId,cursor);
        if(allowedEvents)page.items=page.items.filter(r=>allowedEvents.includes(r.entity));
        return json(res,200,page);
      }
      const adapter=createTenantPostgrestAdapter({route,headers,fetchImpl:fetcher});
      if(req.method==='GET')return json(res,200,id?await adapter.find(table,id):await adapter.list(table,{limit,offset}));
      if(req.method==='POST')return json(res,201,await adapter.insert(table,payload));
      if(req.method==='PATCH')return json(res,200,await adapter.update(table,id,payload));
      return json(res,200,{deleted:await adapter.delete(table,id)});
    }catch{if(!res.headersSent)json(res,503,{error:'Canonical data operation unavailable'});else res.end();}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  createCanonicalGateway({key:process.env.CANONICAL_GATEWAY_KEY,jwtSecret:process.env.CANONICAL_JWT_SECRET,identityKey:process.env.CANONICAL_IDENTITY_KEY,identitySecret:process.env.CANONICAL_IDENTITY_JWT_SECRET}).listen(4200,'0.0.0.0');
}
