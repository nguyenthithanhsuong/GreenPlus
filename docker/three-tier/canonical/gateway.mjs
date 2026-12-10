/** Operator-only canonical data-plane gateway. Never a browser or production auth endpoint. */
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { canonicalRoute, READ_TABLES, WRITE_TABLES, TARGETS, UUID } from './contract.mjs';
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
function authorized(supplied,secret){return validSecret(supplied)&&timingSafeEqual(Buffer.from(supplied),Buffer.from(secret));}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function body(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>65536)throw Error('body too large');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function request(fetcher,url,init={}){const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('upstream unavailable');return r.json();}
export function createCanonicalGateway({key,jwtSecret,fetcher=fetch}){
  if(!validSecret(key)||!validSecret(jwtSecret)||key===jwtSecret)throw Error('Configure independent canonical gateway and JWT secrets');
  return createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'live',applicationParity:false});
      if(!authorized(req.headers['x-greenplus-canonical-key'],key))return json(res,401,{error:'Unauthorized'});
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
      if(!UUID.test(storeId)||id&&!UUID.test(id)||!READ_TABLES.includes(table))return json(res,404,{error:'Unknown collection'});
      const write=req.method!=='GET';
      if(!['GET','POST','PATCH','DELETE'].includes(req.method)||write&&!WRITE_TABLES.includes(table)||req.method==='POST'&&id||['PATCH','DELETE'].includes(req.method)&&!id)return json(res,405,{error:'Operation not supported'});
      const params=[...url.searchParams];
      if(params.some(([k,v])=>write||id||!['limit','offset'].includes(k)||!/^\d+$/.test(v))||new Set(params.map(x=>x[0])).size!==params.length)return json(res,400,{error:'Invalid query'});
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
      const adapter=createTenantPostgrestAdapter({route,headers,fetchImpl:fetcher});
      if(req.method==='GET')return json(res,200,id?await adapter.find(table,id):await adapter.list(table,{limit,offset}));
      if(req.method==='POST')return json(res,201,await adapter.insert(table,payload));
      if(req.method==='PATCH')return json(res,200,await adapter.update(table,id,payload));
      return json(res,200,{deleted:await adapter.delete(table,id)});
    }catch{if(!res.headersSent)json(res,503,{error:'Canonical data operation unavailable'});else res.end();}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  createCanonicalGateway({key:process.env.CANONICAL_GATEWAY_KEY,jwtSecret:process.env.CANONICAL_JWT_SECRET}).listen(4200,'0.0.0.0');
}
