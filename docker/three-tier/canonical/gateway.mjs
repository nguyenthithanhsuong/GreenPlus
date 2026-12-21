/** Canonical operator data plane plus a restricted server-side Admin session pilot. No public browser credentials. */
import { createServer } from 'node:http';
import { createCatalogPressure } from './catalog-pressure.mjs';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { canonicalRoute, READ_TABLES, WRITE_TABLES, TARGETS, UUID } from './contract.mjs';
import { identityJwt,identityRequest,canonicalActor } from './identity.mjs';
import { BUSINESS_OPS,BUSINESS_ROLE,businessPayload } from './business.mjs';
import { PORTAL_TABLES,PORTAL_RPCS,portalAuthorize,portalJwt } from './portal.mjs';
import {routedRequest,routeSnapshot} from '../../../packages/location/routed-checkout.mjs';
import { quoteRoutedShipping } from '../../../packages/location/shipping-fee.mjs';
import { eventCursor,validateEvents,validateEventHead,eventEntities } from './realtime.mjs';
import { createTenantPostgrestAdapter } from '../../../packages/tenant-routing/postgrest-adapter.mjs';
import { validateTenantWrite } from '../../../packages/tenant-routing/tenant-schema.mjs';
import { parseMomoNotification } from '../../../packages/payment-gateways/momo.mjs';
import { parseVnpayNotification } from '../../../packages/payment-gateways/vnpay.mjs';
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
function catalogWriterJwt(secret,now=Math.floor(Date.now()/1000)){
 if(!validSecret(secret))throw Error('Invalid canonical JWT secret');
 const input=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'greenplus_canonical_catalog_writer',aud:'greenplus-canonical',iat:now,exp:now+30});
 return input+'.'+createHmac('sha256',secret).update(input).digest('base64url');
}
function authorized(supplied,secret){return validSecret(supplied)&&timingSafeEqual(Buffer.from(supplied),Buffer.from(secret));}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function body(req,max=65536){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw Error('body too large');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function request(fetcher,url,init={}){const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('upstream unavailable');return r.json();}
export function createCanonicalGateway({key,jwtSecret,identityKey,identitySecret,fetcher=fetch,routingEndpoint=process.env.GREENPLUS_ROAD_ROUTING_URL,catalogRpm=Number(process.env.GREENPLUS_DEMO_CATALOG_RPM||0)}){
  if(!validSecret(key)||!validSecret(jwtSecret)||key===jwtSecret)throw Error('Configure independent canonical gateway and JWT secrets');
  if((identityKey||identitySecret)&&(!validSecret(identityKey)||!validSecret(identitySecret)||new Set([key,jwtSecret,identityKey,identitySecret]).size!==4))throw Error('Independent identity credentials required');
  const pressure=createCatalogPressure({rpm:catalogRpm});
  return createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{status:'live',applicationParity:false});
      // Private operator endpoint: deliberately outside the remote bridge allowlist.
      if(url.pathname==='/internal/catalog-pressure'){
        if(!authorized(req.headers['x-greenplus-canonical-key'],key))return json(res,401,{error:'Unauthorized'});
        if(req.method!=='GET'||url.search)return json(res,405,{error:'Method not allowed'});
        return json(res,200,pressure.snapshot());
      }
      const momoNotify=url.pathname==='/v1/payments/momo/notify';
      const vnpayNotify=url.pathname==='/v1/payments/vnpay/notify';
      if(momoNotify||vnpayNotify){
        if(momoNotify&&req.method!=='POST'||vnpayNotify&&req.method!=='GET')return json(res,405,{error:'Method not allowed'});
        let params;
        if(momoNotify){try{params=await body(req,8192);}catch{return json(res,400,{error:'Invalid notification'});}}
        else{
          if(url.search.length>8192)return json(res,400,{error:'Invalid notification'});
          params={};for(const [name,value] of url.searchParams){if(Object.hasOwn(params,name))return json(res,400,{error:'Duplicate parameter'});params[name]=value;}
        }
        try{
          const provider=momoNotify?'momo':'vnpay';
          const reference=String(momoNotify?params.orderId:params.vnp_TxnRef??'');
          const match=/^G([A-Za-z0-9_-]{22})[A-Za-z0-9_-]{22}$/.exec(reference);
          if(!match)return momoNotify?json(res,400,{error:'Invalid notification'}):json(res,200,{RspCode:'01',Message:'Order not found'});
          const storeBytes=Buffer.from(match[1],'base64url');if(storeBytes.length!==16)return json(res,400,{error:'Invalid notification'});
          const h=storeBytes.toString('hex');const storeId=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
          const rows=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${storeId}&select=store_id,tier,slot,status&limit=2`);
          if(!Array.isArray(rows)||rows.length!==1||!['ACTIVE','SUSPENDED'].includes(rows[0].status))return momoNotify?json(res,404,{error:'Payment attempt not found'}):json(res,200,{RspCode:'01',Message:'Order not found'});
          const route=canonicalRoute({...rows[0],status:'ACTIVE'},storeId);
          const headers={Authorization:`Bearer ${canonicalJwt(route,true,jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema};
          const lookup=await request(fetcher,route.url+'rpc/gp_lookup_payment_attempt',{method:'POST',headers,body:JSON.stringify({p_reference:reference,p_provider:provider})});
          if(!lookup||lookup.reference!==reference||lookup.provider!==provider)return momoNotify?json(res,404,{error:'Payment attempt not found'}):json(res,200,{RspCode:'01',Message:'Order not found'});
          const event=momoNotify
            ?parseMomoNotification(params,{expectedReference:reference,expectedAmount:Number(lookup.amount)})
            :parseVnpayNotification(params,{expectedReference:reference,expectedAmount:Number(lookup.amount)});
          if(!event.eventKey||event.success&&!event.transactionId)throw Error('Invalid provider transaction');
          await request(fetcher,route.url+'rpc/gp_apply_payment_notification',{method:'POST',headers,body:JSON.stringify({p_provider:event.provider,p_reference:event.reference,p_transaction:event.transactionId,p_amount:event.amount,p_success:event.success,p_event_key:event.eventKey})});
          if(momoNotify){res.writeHead(204,{'Cache-Control':'no-store'});return res.end();}
          return json(res,200,{RspCode:'00',Message:'Confirm Success'});
        }catch(error){
          console.error('Payment notification rejected',error?.code??'provider-validation');
          return momoNotify?json(res,400,{error:'Invalid notification'}):json(res,200,{RspCode:error?.code==='PAYMENT_ATTEMPT_MISMATCH'?'04':'97',Message:'Invalid signature or amount'});
        }
      }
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
      const maintenance=/^\/v1\/control\/maintenance\/([a-f0-9-]{36})\/(seed|claim|finish|cleanup|retry)$/.exec(url.pathname);
      if(maintenance){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        if(req.method!=='POST'||url.search||!UUID.test(maintenance[1]))return json(res,405,{error:'Unsupported maintenance request'});
        const [,storeId,action]=maintenance;
        let args;try{args=await body(req,262144);}catch{return json(res,400,{error:'Invalid maintenance payload'});}
        if(!args||typeof args!=='object'||Array.isArray(args))return json(res,400,{error:'Invalid maintenance payload'});
        const allowed=action==='finish'?['jobId','lease','failed','result']:action==='retry'?['jobId']:[];
        if(Object.keys(args).some(k=>!allowed.includes(k))||
          (['finish','retry'].includes(action)&&!UUID.test(args.jobId??''))||
          (action==='finish'&&(!UUID.test(args.lease??'')||typeof args.failed!=='boolean'||
            (args.failed?args.result!==null:!args.result||typeof args.result!=='object'||Array.isArray(args.result)))))
          return json(res,400,{error:'Invalid maintenance payload'});
        const rows=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${storeId}&select=store_id,tier,slot,status&limit=2`);
        if(!Array.isArray(rows)||rows.length!==1||
          !(rows[0].status==='ACTIVE'||(action==='cleanup'&&rows[0].status==='SUSPENDED')))
          return json(res,404,{error:'Tenant unavailable'});
        const route=canonicalRoute({...rows[0],status:'ACTIVE'},storeId);
        const rpcs={seed:'gp_seed_ai_jobs',claim:'gp_claim_ai_job',finish:'gp_finish_ai_job',cleanup:'gp_cleanup_live_positions',retry:'gp_retry_ai_job'};
        const payload={p_store:storeId};
        if(action==='finish')Object.assign(payload,{p_job:args.jobId,p_lease:args.lease,p_result:args.result,p_failed:args.failed});
        if(action==='retry')payload.p_job=args.jobId;
        const headers={Authorization:`Bearer ${canonicalJwt(route,true,jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema};
        const result=await request(fetcher,route.url+'rpc/'+rpcs[action],{method:'POST',headers,body:JSON.stringify(payload)});
        return json(res,200,result);
      }
      if(url.pathname==='/v1/control/tenants'){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
        const token=req.headers['x-greenplus-session'];
        if(typeof token!=='string'||!/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return json(res,403,{error:'Session denied'});
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        const hash=createHash('sha256').update(token).digest('hex');
        const sessions=await lookup('gp_sessions',{select:'user_id,portal,expires_at,revoked_at',token_hash:`eq.${hash}`,portal:'eq.admin',revoked_at:'is.null',limit:'2'});
        if(!Array.isArray(sessions)||sessions.length!==1||sessions[0].revoked_at!==null||!(Date.parse(sessions[0].expires_at)>Date.now()))return json(res,403,{error:'Session denied'});
        const actorId=sessions[0].user_id;
        const actors=await lookup('users',{select:'user_id,status,roles(role_name,is_admin,is_manager,is_employee)',user_id:`eq.${actorId}`,limit:'2'});
        if(!Array.isArray(actors)||actors.length!==1||actors[0].status!=='active')return json(res,403,{error:'Account denied'});
        const roleRel=Array.isArray(actors[0].roles)?actors[0].roles[0]:actors[0].roles;
        const actorRole=String(roleRel?.role_name??'').toLowerCase();
        if(!['admin','manager','employee'].includes(actorRole))return json(res,403,{error:'Forbidden'});
        let isPlatformAdmin=false;
        let allowedStoreIds=null;
        if(actorRole==='admin'){
          const admins=await lookup('platform_admins',{select:'user_id',user_id:`eq.${actorId}`,limit:'2'});
          if(!Array.isArray(admins)||admins.length!==1)return json(res,403,{error:'Platform membership required'});
          isPlatformAdmin=true;
        }else{
          const [owned,mems]=await Promise.all([
            lookup('stores',{select:'store_id',manager_id:`eq.${actorId}`,limit:'500'}),
            lookup('store_members',{select:'store_id',user_id:`eq.${actorId}`,status:'eq.active',limit:'500'}),
          ]);
          allowedStoreIds=new Set([...(Array.isArray(owned)?owned:[]),...(Array.isArray(mems)?mems:[])].map(r=>r.store_id).filter(Boolean));
        }
        const [registryRows,controlStores]=await Promise.all([
          request(fetcher,`${CATALOG}tenant_registry?select=store_id,tier,slot,status,bound_at&limit=500`),
          isPlatformAdmin?lookup('stores',{select:'store_id,name,status',limit:'500'}):Promise.resolve([]),
        ]);
        const rows=(Array.isArray(registryRows)?registryRows:[]).filter(r=>isPlatformAdmin||allowedStoreIds?.has(r.store_id));
        const items=await Promise.all(rows.map(async rec=>{
          let databaseKey=null,schema=null,projectionSynced=false,projectedStatus=null;
          let assignmentKind='dynamic';
          if(rec.tier==='regular'&&rec.slot==='shared'){databaseKey='shared';schema='public';assignmentKind='shared';}
          else if(['pro_a','pro_b'].includes(rec.slot)){databaseKey='shared';schema=rec.slot;assignmentKind='fixed';}
          else if(['enterprise_a','enterprise_b'].includes(rec.slot)){databaseKey=rec.slot;schema='public';assignmentKind='fixed';}
          else if(rec.tier==='pro'){databaseKey='shared';schema=rec.slot;}
          else if(rec.tier==='enterprise'){databaseKey=rec.slot;schema='public';}
          if(['ACTIVE','PROVISIONED','SUSPENDED'].includes(rec.status)){
            try{
              const route=canonicalRoute({...rec,status:'ACTIVE'},rec.store_id);
              const pr=await fetcher(`${route.url}stores?store_id=eq.${rec.store_id}&select=store_id,status&limit=2`,{headers:{Authorization:`Bearer ${canonicalJwt(route,false,jwtSecret)}`,'Accept-Profile':route.schema},redirect:'error',signal:AbortSignal.timeout(4000)});
              if(pr.ok){const pData=await pr.json();if(Array.isArray(pData)&&pData.length===1){projectionSynced=true;projectedStatus=pData[0].status??null;}}
            }catch{}
          }
          if(!isPlatformAdmin){
            return {storeId:rec.store_id,tier:rec.tier,registryStatus:rec.status,projectionSynced,projectedStatus};
          }
          return {storeId:rec.store_id,tier:rec.tier,slot:rec.slot,registryStatus:rec.status,boundAt:rec.bound_at,databaseKey,schema,assignmentKind,projectionSynced,projectedStatus};
        }));
        let spareSlots=[];
        let orphanedTenants=[];
        if(isPlatformAdmin){
          const boundSlots=new Set(rows.map(r=>r.slot));
          const fixedDefs=[
            {slot:'pro_a',tier:'pro',databaseKey:'shared',schema:'pro_a'},
            {slot:'pro_b',tier:'pro',databaseKey:'shared',schema:'pro_b'},
            {slot:'enterprise_a',tier:'enterprise',databaseKey:'enterprise_a',schema:'public'},
            {slot:'enterprise_b',tier:'enterprise',databaseKey:'enterprise_b',schema:'public'},
          ];
          spareSlots=fixedDefs.filter(d=>!boundSlots.has(d.slot));
          const controlIds=new Set((Array.isArray(controlStores)?controlStores:[]).map(s=>s.store_id));
          orphanedTenants=rows.filter(r=>!controlIds.has(r.store_id)).map(r=>({storeId:r.store_id,tier:r.tier,slot:r.slot,registryStatus:r.status}));
        }
        return json(res,200,{isPlatformAdmin,items,spareSlots,orphanedTenants});
      }
      if(url.pathname==='/v1/control/sync'){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        if(req.method!=='POST')return json(res,405,{error:'Unsupported control sync method'});
        let syncReq;try{syncReq=await body(req);}catch{return json(res,400,{error:'Invalid control sync payload'});}
        const optUuid=v=>v===undefined||v===null?null:(UUID.test(String(v))?String(v).toLowerCase():undefined);
        const storeId=optUuid(syncReq?.storeId),userId=optUuid(syncReq?.userId),roleId=optUuid(syncReq?.roleId);
        const deletedStoreId=optUuid(syncReq?.deletedStoreId),deletedUserId=optUuid(syncReq?.deletedUserId),deletedRoleId=optUuid(syncReq?.deletedRoleId);
        const deletedMemberUserId=optUuid(syncReq?.deletedMemberUserId);
        const storeStatus=syncReq?.storeStatus===undefined?undefined:String(syncReq.storeStatus);
        const requestedTier=syncReq?.tier===undefined?null:String(syncReq.tier).toLowerCase();
        if([storeId,userId,roleId,deletedStoreId,deletedUserId,deletedRoleId,deletedMemberUserId].some(v=>v===undefined))return json(res,400,{error:'Invalid control sync identifiers'});
        if(requestedTier!==null&&!['regular','basic'].includes(requestedTier))return json(res,400,{error:'Unsupported sync tier'});
        const token=req.headers['x-greenplus-session'];
        if(typeof token!=='string'||!/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return json(res,403,{error:'Session denied'});
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        const hash=createHash('sha256').update(token).digest('hex');
        const sessions=await lookup('gp_sessions',{select:'user_id,portal,expires_at,revoked_at',token_hash:`eq.${hash}`,portal:'eq.admin',revoked_at:'is.null',limit:'2'});
        if(!Array.isArray(sessions)||sessions.length!==1||sessions[0].revoked_at!==null||!(Date.parse(sessions[0].expires_at)>Date.now()))return json(res,403,{error:'Session denied'});
        const actorId=sessions[0].user_id;
        const actors=await lookup('users',{select:'user_id,status,roles(role_name)',user_id:`eq.${actorId}`,limit:'2'});
        if(!Array.isArray(actors)||actors.length!==1||actors[0].status!=='active')return json(res,403,{error:'Account denied'});
        const actorRole=(Array.isArray(actors[0].roles)?actors[0].roles[0]?.role_name:actors[0].roles?.role_name)?.toLowerCase();
        if(!['admin','manager'].includes(actorRole))return json(res,403,{error:'Forbidden'});
        if(actorRole==='admin'){
          const admins=await lookup('platform_admins',{select:'user_id',user_id:`eq.${actorId}`,limit:'2'});
          if(!Array.isArray(admins)||admins.length!==1)return json(res,403,{error:'Platform membership required'});
        }else{
          if(deletedStoreId||roleId||deletedRoleId||!storeId||(storeStatus!==undefined)||requestedTier!==null)return json(res,403,{error:'Manager sync scope restricted'});
          await canonicalActor({token,portal:'admin',storeId,lookup}).catch(()=>null);
          const [owned,mems]=await Promise.all([
            lookup('stores',{select:'store_id',store_id:`eq.${storeId}`,manager_id:`eq.${actorId}`,limit:'1'}),
            lookup('store_members',{select:'store_id',store_id:`eq.${storeId}`,user_id:`eq.${actorId}`,status:'eq.active',limit:'1'}),
          ]);
          if(!(Array.isArray(owned)&&owned.length===1)&&!(Array.isArray(mems)&&mems.length===1))return json(res,403,{error:'Store access denied'});
          if(userId){
            const targets=await lookup('users',{select:'user_id,store_id,roles(is_employee)',user_id:`eq.${userId}`,limit:'2'});
            const tRel=targets?.[0]?.roles;const isEmp=Array.isArray(tRel)?tRel[0]?.is_employee:tRel?.is_employee;
            if(!isEmp)return json(res,403,{error:'Employee target required'});
          }
        }
        if(actorRole==='admin'&&(storeId||deletedStoreId)){
          const catResp=await fetcher(`${CATALOG}rpc/gp_catalog_sync_store`,{method:'POST',headers:{Authorization:`Bearer ${catalogWriterJwt(jwtSecret)}`,'Content-Type':'application/json','Content-Profile':'canonical_catalog','Accept-Profile':'canonical_catalog'},body:JSON.stringify({p_store:deletedStoreId??storeId,p_status:deletedStoreId?'DELETED':(storeStatus??'active'),p_tier:requestedTier?'regular':null}),redirect:'error',signal:AbortSignal.timeout(8000)});
          if(!catResp.ok)throw Error('Catalog sync rejected');
        }
        const registryRows=await request(fetcher,`${CATALOG}tenant_registry?select=store_id,tier,slot,status&limit=500`);
        const activeOrSuspended=(Array.isArray(registryRows)?registryRows:[]).filter(r=>r.status==='ACTIVE'||r.status==='SUSPENDED'||(r.status==='PROVISIONED'&&r.store_id===storeId));
        let targets=storeId&&!deletedStoreId&&!userId&&!roleId&&!deletedUserId&&!deletedRoleId&&!deletedMemberUserId
          ?activeOrSuspended.filter(r=>r.store_id===storeId)
          :actorRole==='manager'
            ?activeOrSuspended.filter(r=>r.store_id===storeId)
            :activeOrSuspended;
        if(deletedStoreId&&!targets.some(r=>r.store_id===deletedStoreId)){
          const sharedRef=activeOrSuspended.find(r=>r.tier==='regular'&&r.slot==='shared');
          if(sharedRef)targets=[{store_id:deletedStoreId,tier:'regular',slot:'shared',status:'ACTIVE'}];
        }
        const roleSelect='role_id,role_name,description,is_customer,is_admin,is_manager,is_employee,is_shipper';
        const userSelect='user_id,role_id,store_id,name,email,password,phone,address,latitude,longitude,image_url,status';
        const [roleRows,userRows,storeRows,memberRows]=await Promise.all([
          roleId?lookup('roles',{select:roleSelect,role_id:`eq.${roleId}`,limit:'1'}):Promise.resolve([]),
          userId?lookup('users',{select:userSelect,user_id:`eq.${userId}`,limit:'1'}):Promise.resolve([]),
          storeId&&!deletedStoreId?lookup('stores',{select:'store_id,name,description,address,ward,district,city,phone,email,manager_id,status,latitude,longitude,opening_time,closing_time',store_id:`eq.${storeId}`,limit:'1'}):Promise.resolve([]),
          storeId&&userId&&!deletedStoreId&&!deletedUserId?lookup('store_members',{select:'store_id,user_id,role_id,status',store_id:`eq.${storeId}`,user_id:`eq.${userId}`,limit:'1'}):Promise.resolve([]),
        ]);
        let userRoleRow=null;
        if(userRows?.[0]?.role_id){
          const ur=await lookup('roles',{select:roleSelect,role_id:`eq.${userRows[0].role_id}`,limit:'1'});
          userRoleRow=ur?.[0]??null;
        }
        let memberRoleRow=null;
        if(memberRows?.[0]?.role_id){
          const mr=await lookup('roles',{select:roleSelect,role_id:`eq.${memberRows[0].role_id}`,limit:'1'});
          memberRoleRow=mr?.[0]??null;
        }
        let managerRow=null,managerRoleRow=null;
        if(storeRows?.[0]?.manager_id&&storeRows[0].manager_id!==userId){
          const mr=await lookup('users',{select:userSelect,user_id:`eq.${storeRows[0].manager_id}`,limit:'1'});
          managerRow=mr?.[0]??null;
          if(managerRow?.role_id){
            const mrr=await lookup('roles',{select:roleSelect,role_id:`eq.${managerRow.role_id}`,limit:'1'});
            managerRoleRow=mrr?.[0]??null;
          }
        }else if(storeRows?.[0]?.manager_id&&storeRows[0].manager_id===userId){
          managerRow=userRows?.[0]??null;
          managerRoleRow=userRoleRow;
        }
        const syncedScopes=new Set();
        for(const rec of targets){
          const route=canonicalRoute({...rec,status:'ACTIVE'},rec.store_id);
          const scopeKey=`${route.databaseKey}:${route.schema}`;
          if(syncedScopes.has(scopeKey)&&!storeRows?.[0]&&!deletedStoreId)continue;
          syncedScopes.add(scopeKey);
          const syncPayload={};
          if(roleRows?.[0])syncPayload.role=roleRows[0];
          if(userRoleRow)syncPayload.user_role=userRoleRow;
          if(memberRoleRow)syncPayload.member_role=memberRoleRow;
          if(managerRoleRow&&rec.store_id===storeId)syncPayload.manager_role=managerRoleRow;
          if(managerRow&&rec.store_id===storeId)syncPayload.manager_user=managerRow;
          if(userRows?.[0])syncPayload.user=userRows[0];
          if(storeRows?.[0]&&rec.store_id===storeId)syncPayload.store=storeRows[0];
          if(memberRows?.[0]&&rec.store_id===storeId)syncPayload.member=memberRows[0];
          if(deletedMemberUserId&&storeId&&rec.store_id===storeId){syncPayload.delete_member_store=storeId;syncPayload.delete_member_user=deletedMemberUserId;}
          if(deletedUserId)syncPayload.delete_user=deletedUserId;
          if(deletedStoreId&&rec.store_id===deletedStoreId)syncPayload.delete_store=deletedStoreId;
          if(deletedRoleId)syncPayload.delete_role=deletedRoleId;
          if(Object.keys(syncPayload).length){
            const r=await fetcher(route.url+'rpc/gp_canonical_sync_projection',{method:'POST',headers:{Authorization:`Bearer ${businessJwt(route,{userId:actorId,storeId:route.storeId},'control',jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema},body:JSON.stringify({p_data:syncPayload}),redirect:'error',signal:AbortSignal.timeout(8000)});
            if(!r.ok){
              let errText='';try{errText=await r.text();}catch{}
              console.error('[canonical-gateway] sync projection failed',{scopeKey,status:r.status,detail:errText.slice(0,240)});
              throw Error('Tenant projection sync rejected');
            }
          }
        }
        return json(res,200,{ok:true,synced:syncedScopes.size});
      }
      if(url.pathname.startsWith('/v1/portal/')){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        const portalName=String(req.headers['x-greenplus-portal']??'admin').toLowerCase();
        if(!['admin','client','shipper','guest'].includes(portalName))return json(res,403,{error:'Unsupported portal scope'});
        const rpcMatch=/^\/v1\/portal\/tenants\/([0-9a-f-]{36})\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
        const portalMatch=rpcMatch?null:/^\/v1\/portal\/tenants\/([0-9a-f-]{36})\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
        if(!rpcMatch&&!portalMatch)return json(res,405,{error:'Unsupported portal operation'});
        const store=rpcMatch?rpcMatch[1]:portalMatch[1];
        const table=portalMatch?portalMatch[2]:null;
        const rpcName=rpcMatch?rpcMatch[2]:null;
        if(!UUID.test(store))return json(res,400,{error:'Invalid store scope'});
        if(rpcName&&(!Object.hasOwn(PORTAL_RPCS,rpcName)||req.method!=='POST'))return json(res,405,{error:'Unsupported portal operation'});
        if(table&&(!Object.hasOwn(PORTAL_TABLES,table)||!Object.hasOwn(PORTAL_TABLES[table],req.method)))return json(res,405,{error:'Unsupported portal operation'});
        if(url.search.length>8192)return json(res,400,{error:'Query too large'});
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        let actor;
        try{actor=await portalAuthorize({token:req.headers['x-greenplus-session'],portal:portalName,storeId:store,table,rpc:rpcName,method:req.method,lookup});}
        catch{return json(res,403,{error:'Session or permission denied'});}
        const records=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${store}&status=eq.ACTIVE&select=store_id,tier,slot,status&limit=2`);
        if(!Array.isArray(records)||records.length!==1)return json(res,404,{error:'Tenant not active'});
        const route=canonicalRoute(records[0],store);
        const portalAuth=portalJwt(route,actor,jwtSecret);
        const storeRows=await request(fetcher,`${route.url}stores?store_id=eq.${store}&status=eq.active&select=store_id,status&limit=2`,{headers:{Authorization:`Bearer ${portalAuth}`,'Accept-Profile':route.schema}});
        if(!Array.isArray(storeRows)||storeRows.length!==1||storeRows[0].store_id!==store||storeRows[0].status!=='active')return json(res,503,{error:'Canonical store unavailable'});
        if(rpcName){
          const spec=PORTAL_RPCS[rpcName];
          let rpcBody;try{rpcBody=await body(req,262144);}catch{return json(res,400,{error:'Invalid RPC payload'});}
          if(!rpcBody||typeof rpcBody!=='object'||Array.isArray(rpcBody))return json(res,400,{error:'Invalid RPC payload'});
          const coerced={...rpcBody,[spec.storeField]:store};
          if(spec.actorField&&portalName!=='admin')coerced[spec.actorField]=actor.userId;
          const headers={Authorization:`Bearer ${portalAuth}`,'Accept-Profile':route.schema,'Content-Profile':route.schema,'Content-Type':'application/json'};
          const r=await fetcher(`${route.url}rpc/${rpcName}`,{method:'POST',headers,body:JSON.stringify(coerced),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
          if(!r.ok){
            let detail;try{detail=await r.json();}catch{}
            const safeCode=['PGRST116','23505','23503','23514','22P02','22023','42501','P0002'].includes(detail?.code)?detail.code:null;
            return json(res,r.status>=500?503:r.status,{message:'Portal RPC rejected',code:safeCode??'PORTAL_RPC_REJECTED'});
          }
          const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
          for(const h of ['content-type','content-range','preference-applied'])if(r.headers.has(h))out[h]=r.headers.get(h);
          const bytes=r.status===204?Buffer.alloc(0):Buffer.from(await r.arrayBuffer());
          return (res.writeHead(r.status,out),res.end(bytes));
        }
        const sp=new URLSearchParams(url.searchParams);
        if(req.method!=='POST')sp.append('store_id',`eq.${store}`);
        if(portalName==='guest'&&table==='ai_knowledge'){
          sp.append('enabled','eq.true');sp.append('review_status','eq.approved');sp.append('guest_visible','eq.true');sp.append('audience','eq.customer');sp.append('deleted_at','is.null');
        }
        if(['client','shipper'].includes(portalName)){
          if(['ai_conversations','ai_usage_windows','carts'].includes(table)&&req.method!=='POST'){
            sp.append(table==='ai_usage_windows'?'actor_id':table==='ai_conversations'?'actor_id':'user_id',`eq.${actor.userId}`);
          }
          if(table==='support_inquiries'&&req.method!=='POST'){
            sp.append('created_by',`eq.${actor.userId}`);
          }
          if(table==='support_threads'&&req.method!=='POST'){
            sp.append(portalName==='client'?'customer_id':'shipper_id',`eq.${actor.userId}`);
          }
          if(table==='orders'&&req.method!=='POST'&&portalName==='client'){
            sp.append('user_id',`eq.${actor.userId}`);
          }
        }
        const qs=sp.toString()?`?${sp.toString()}`:'';
        const headers={Authorization:`Bearer ${portalAuth}`,'Accept-Profile':route.schema,'Content-Profile':route.schema};
        for(const h of ['accept','prefer','range','range-unit'])if(typeof req.headers[h]==='string')headers[h]=req.headers[h];
        let payload;
        if(['POST','PATCH'].includes(req.method)){
          let parsed;try{parsed=await body(req,262144);}catch{return json(res,400,{error:'Invalid payload'});}
          if(req.method==='POST'){
            const rows=Array.isArray(parsed)?parsed:[parsed];
            if(!rows.length||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||row.store_id!=null&&row.store_id!==store))return json(res,400,{error:'Invalid portal insert payload'});
            const scoped=rows.map(row=>{
              const next={...row,store_id:store};
              if(['client','shipper'].includes(portalName)){
                const portalDbRole=portalName==='client'?'customer':portalName;
                if(table==='ai_conversations'){next.actor_id=actor.userId;next.role=portalDbRole;}
                if(table==='ai_messages')next.actor_id=actor.userId;
                if(table==='support_inquiries'){next.created_by=actor.userId;next.created_role=portalDbRole;}
                if(['support_messages','support_inquiry_messages'].includes(table)){next.sender_id=actor.userId;next.sender_role=portalDbRole;}
                if(table==='support_threads'&&portalName==='client')next.customer_id=actor.userId;
              }
              return next;
            });
            payload=JSON.stringify(Array.isArray(parsed)?scoped:scoped[0]);
          }else{
            if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.store_id!=null&&parsed.store_id!==store)return json(res,400,{error:'Invalid portal update payload'});
            const copy={...parsed};delete copy.store_id;
            payload=JSON.stringify(copy);
          }
          headers['Content-Type']='application/json';
        }
        const r=await fetcher(route.url+table+qs,{method:req.method,headers,body:payload,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
        if(!r.ok){
          let detail;try{detail=await r.json();}catch{}
          const safeCode=['PGRST116','P0002','42501','23505','23503','23514','40001','40P01','22P02','22023'].includes(detail?.code)?detail.code:null;
          return json(res,r.status>=500?503:r.status,{message:'Portal data operation rejected',code:safeCode??'PORTAL_REJECTED',...(safeCode==='PGRST116'?{details:detail?.details}:{})});
        }
        const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
        for(const h of ['content-type','content-range','preference-applied'])if(r.headers.has(h))out[h]=r.headers.get(h);
        const bytes=req.method==='HEAD'||r.status===204?Buffer.alloc(0):Buffer.from(await r.arrayBuffer());
        if(bytes.length>4*1024*1024)return json(res,503,{error:'Portal response too large'});
        res.writeHead(r.status,out);return res.end(bytes);
      }
      const businessRoute=/^\/v1\/app\/tenants\/([0-9a-f-]{36})\/actions\/([a-z-]+)$/.exec(url.pathname);
      if(businessRoute){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        const [,store,op]=businessRoute,policy=BUSINESS_OPS[op];
        if(!UUID.test(store)||!Object.hasOwn(BUSINESS_OPS,op)||req.method!=='POST'||url.search||req.headers['x-greenplus-portal']!==policy.portal)return json(res,405,{error:'Unsupported business action'});
        let payload;try{payload=businessPayload(op,await body(req));}catch{return json(res,400,{error:'Invalid business payload'});}
        const lookup=(name,params)=>request(fetcher,'http://canonical-identity-rest:3000/'+name+'?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${identityJwt(identitySecret)}`,'Accept-Profile':'gp_control'}});
        let actor;try{actor=await canonicalActor({token:req.headers['x-greenplus-session'],portal:policy.portal,storeId:store,permission:policy.permission,lookup});if(policy.portal==='shipper'&&actor.role!=='shipper')throw Error('Shipper write requires shipper role');}catch{return json(res,403,{error:'Session or permission denied'});}
        const assignment = op==='admin-delivery-assign';
        const startsDelivery = op==='admin-order-status'&&payload.p_status==='delivering';
        if((assignment||startsDelivery||['admin-delivery-fleet','admin-dispatch-candidates'].includes(op))&&!['manager','employee'].includes(actor.role))
          return json(res,403,{error:'Staff dispatch access required'});
        const extraPermission = assignment&&payload.p_status&&payload.p_status!=='assigned' ? 'orders.update_status'
          : startsDelivery&&payload.p_employee ? 'orders.assign' : null;
        if(extraPermission){
          try {
            await canonicalActor({token:req.headers['x-greenplus-session'],portal:policy.portal,storeId:store,permission:extraPermission,lookup});
          } catch { return json(res,403,{error:'Assignment permission denied'}); }
        }
        const records=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${store}&status=eq.ACTIVE&select=store_id,tier,slot,status&limit=2`);
        if(!Array.isArray(records)||records.length!==1)return json(res,404,{error:'Tenant not active'});
        const route=canonicalRoute(records[0],store);
        const rpc=async(name,data)=>{const r=await fetcher(route.url+'rpc/'+name,{method:'POST',headers:{Authorization:`Bearer ${businessJwt(route,actor,policy.portal,jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema},body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(8000)});if(!r.ok){let detail;try{detail=await r.json();}catch{}throw Object.assign(Error('Canonical business action rejected'),{rpcCode:detail?.code});}return r.json();};
        if(['shipping-quote','checkout','checkout-selected','buy-now'].includes(op)){
          // Only a centrally owned saved address is accepted; the gateway, not the caller, calculates the fee.
          const rows=await lookup('gp_customer_addresses',{select:'id,user_id,address,latitude,longitude',id:`eq.${payload.addressId}`,user_id:`eq.${actor.userId}`,limit:'2'});
          if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==payload.addressId||rows[0].user_id!==actor.userId)return json(res,403,{error:'Address not owned'});
          const a=rows[0],destination={latitude:Number(a.latitude),longitude:Number(a.longitude)};
          if(a.latitude==null||a.longitude==null||!Number.isFinite(destination.latitude)||!Number.isFinite(destination.longitude)||Math.abs(destination.latitude)>90||Math.abs(destination.longitude)>180||typeof a.address!=='string'||a.address.length<5||a.address.length>255)return json(res,400,{error:'Address unavailable'});
          const address={...destination,address:a.address};
          const preview=op==='shipping-quote';
          const requestWithRoute=route=>({p_request:routedRequest(payload.intent,address,{preview,route})});
          const rejectCheckout=error=>{
            const status=error?.rpcCode==='P0002'?404:error?.rpcCode==='42501'?403:['40001','P0001','40P01'].includes(error?.rpcCode)?409:['22023','23514','22P02','22003'].includes(error?.rpcCode)?422:503;
            return json(res,status,{error:status===409?'Checkout changed; refresh the quote and retry':status===404?'Cart item or product unavailable':status===403?'Checkout denied':status===422?'Checkout request or distance rejected':'Checkout unavailable',code:status===409?'CHECKOUT_CONFLICT':'CHECKOUT_REJECTED'});
          };
          if(!preview){
            let existing;try{existing=await rpc('gp_canonical_routed_checkout',requestWithRoute(null));}catch(error){return rejectCheckout(error);}
            if(existing?.order_id)return json(res,200,existing);
            if(existing?.route_required!==true)return json(res,503,{error:'Invalid checkout replay response'});
          }
          const shipping=await rpc('gp_canonical_shipping',{});if(!shipping||typeof shipping!=='object'||Array.isArray(shipping))throw Error('Shipping configuration unavailable');
          const origin=shipping.latitude==null||shipping.longitude==null?null:{latitude:Number(shipping.latitude),longitude:Number(shipping.longitude)};
          let quote;try{quote=await quoteRoutedShipping(shipping.config,origin,destination,{endpoint:routingEndpoint,fetcher});}catch(error){return json(res,error instanceof RangeError||error?.status===422?422:503,{error:'Shipping quote unavailable'});}
          let result;try{result=await rpc('gp_canonical_routed_checkout',requestWithRoute(routeSnapshot(quote,origin)));}catch(error){return rejectCheckout(error);}
          if(preview? !Number.isFinite(result?.fee)||!Number.isFinite(result?.total):!result?.order_id)return json(res,503,{error:'Invalid checkout result'});
          return json(res,200,result);
        }
        let result;try{result=await rpc(policy.rpc,payload);}catch(error){
          if(['delivery-publish','dispatch-publish','admin-delivery-fleet','admin-dispatch-candidates'].includes(op)){
            const status={'P0002':404,'42501':403,'22023':400,'P0001':429}[error?.rpcCode]??503;
            return json(res,status,{error:'Delivery location operation rejected'});
          }
          if(assignment||startsDelivery){
            const status={'P0002':404,'42501':403,'22023':400,'22P02':400,'23514':409,'23505':409,'40001':409,'40P01':409}[error?.rpcCode]??503;
            return json(res,status,{error:status===409?'Order or shipper availability changed; refresh and retry':'Assignment rejected'});
          }
          if(op==='client-complaint-submit'||op==='client-complaints'){const status={'P0002':404,'42501':403,'22023':400,'23514':400}[error?.rpcCode]??503;return json(res,status,{error:'Complaint operation rejected'});}
          if(op==='client-order-cancel'||op==='admin-order-status'){if(error?.rpcCode==='40001')return json(res,409,{error:'Reservation changed; refresh and retry',code:'ORDER_CONFLICT'});}
          if(op==='client-cart'){const status=error?.rpcCode==='P0002'?404:['22023','23514'].includes(error?.rpcCode)?400:503;return json(res,status,{error:status===404?'Cart item or product not found':status===400?'Cart request rejected':'Cart operation unavailable',code:status===404?'CART_NOT_FOUND':status===400?'INVALID_CART':'CART_UNAVAILABLE'});}
          if(['checkout','checkout-selected','buy-now'].includes(op)){const status=error?.rpcCode==='P0002'?404:error?.rpcCode==='40001'?409:error?.rpcCode==='P0001'?409:['22023','23514'].includes(error?.rpcCode)?400:503;return json(res,status,{error:status===404?'Selected product or cart item not found':status===409?'Stock changed during checkout; refresh and try again':status===400?'Checkout request rejected':'Checkout unavailable',code:status===404?'CHECKOUT_NOT_FOUND':status===409?'CHECKOUT_CONFLICT':status===400?'INVALID_CHECKOUT':'CHECKOUT_UNAVAILABLE'});}
          throw error;
        }
        if(['delivery-status','shipper-delivery-detail','admin-delivery-detail','admin-delivery-assign','admin-delivery-status','client-order-detail','client-order-cancel','client-order-note','admin-order-detail','admin-order-status'].includes(op)&&result?.error){
          const errors={not_found:[404,'DELIVERY_NOT_FOUND'],conflict:[409,'DELIVERY_CONFLICT'],invalid_transition:[409,op==='admin-order-status'?'INVALID_ORDER_TRANSITION':'INVALID_STATUS_TRANSITION'],invalid_status:[400,'INVALID_ORDER_STATUS'],order_not_delivering:[409,'ORDER_NOT_DELIVERING'],shipper_unavailable:[400,'SHIPPER_NOT_AVAILABLE']};
          if(['client-order-detail','client-order-note','client-order-cancel'].includes(op)){errors.not_found=[404,'ORDER_NOT_FOUND'];errors.conflict=[409,'ORDER_CONFLICT'];errors.invalid_transition=[409,'INVALID_ORDER_TRANSITION'];}
          if(['admin-order-detail','admin-order-status'].includes(op))errors.not_found=[404,'ORDER_NOT_FOUND'];
          const update=['client-order-note','client-order-cancel','delivery-status','admin-delivery-assign','admin-delivery-status','admin-order-status'].includes(op);
          const [status,code]=errors[result.error]??[503,update?'DELIVERY_UPDATE_FAILED':'DELIVERY_READ_FAILED'];
          return json(res,status,{error:['client-order-detail','admin-order-detail'].includes(op)?'Order unavailable':update?'Business operation rejected':'Delivery detail unavailable',code});
        }
        if(op==='admin-order-status'&&result?.error) return json(res,409,{error:'Order status transition rejected',code:'INVALID_ORDER_TRANSITION'});
        return json(res,200,result);
      }
      const publicCatalogRoute=/^\/v1\/public\/tenants\/([0-9a-f-]{36})\/catalog\/(products|categories)(?:\/([0-9a-f-]{36}))?$/.exec(url.pathname);
      if(url.pathname.startsWith('/v1/public/')){
        if(!identityKey||!authorized(req.headers['x-greenplus-identity-key'],identityKey))return json(res,401,{error:'Unauthorized'});
        if(!publicCatalogRoute||req.method!=='GET'||url.search.length>4096)return json(res,405,{error:'Unsupported catalog operation'});
        const [,store,collection,id]=publicCatalogRoute;
        if(!UUID.test(store)||collection==='categories'&&id||collection==='products'&&id&&!UUID.test(id))return json(res,400,{error:'Invalid catalog scope'});
        const params=[...url.searchParams];
        const allowed=collection==='products'?new Set(['keyword','categoryId','certification','minPrice','maxPrice','sort','page','limit']):new Set(['sort']);
        if(params.some(([name])=>!allowed.has(name))||new Set(params.map(([name])=>name)).size!==params.length)return json(res,400,{error:'Invalid catalog query'});
        const records=await request(fetcher,`${CATALOG}tenant_registry?store_id=eq.${store}&status=eq.ACTIVE&select=store_id,tier,slot,status&limit=2`);
        if(!Array.isArray(records)||records.length!==1)return json(res,404,{error:'Tenant not active'});
        const route=canonicalRoute(records[0],store);
        let rpcName,payload;
        if(collection==='categories'){
          const sort=url.searchParams.get('sort')??'name_asc';
          if(!['name_asc','name_desc','newest'].includes(sort))return json(res,400,{error:'Invalid category sort'});
          rpcName='gp_canonical_catalog_categories';payload={p_sort:sort};
        }else if(id){
          if(params.length)return json(res,400,{error:'Unexpected product detail query'});
          rpcName='gp_canonical_catalog_product';payload={p_product:id};
        }else{
          const uuid=url.searchParams.get('categoryId');
          const number=(name)=>{const value=url.searchParams.get(name);if(value===null)return null;const parsed=Number(value);return Number.isFinite(parsed)?parsed:NaN;};
          const min=number('minPrice'),max=number('maxPrice');
          const page=number('page')??1,limit=number('limit')??20;
          const sort=url.searchParams.get('sort')??'newest';
          const keyword=url.searchParams.get('keyword'),certification=url.searchParams.get('certification');
          if(uuid!==null&&!UUID.test(uuid)||Number.isNaN(min)||Number.isNaN(max)||!Number.isInteger(page)||!Number.isInteger(limit)||
            !['newest','price_asc','price_desc'].includes(sort)||keyword!==null&&keyword.length>150||certification!==null&&certification.length>255)
            return json(res,400,{error:'Invalid product query'});
          rpcName='gp_canonical_catalog_products';
          payload={p_keyword:keyword?.trim()||null,p_category_id:uuid,p_certification:certification?.trim()||null,
            p_min_price:min,p_max_price:max,p_sort:sort,p_page:page,p_limit:limit};
        }
        const admission=pressure.admit(route.storeId,route.databaseKey);
        if(!admission.allowed){
          res.setHeader('Retry-After',String(admission.retryAfter));
          return json(res,429,{error:'Catalog tenant rate limit exceeded'});
        }
        res.once('finish',()=>admission.finish(res.statusCode));
        const r=await fetcher(route.url+'rpc/'+rpcName,{method:'POST',
          headers:{Authorization:`Bearer ${canonicalJwt(route,false,jwtSecret)}`,'Content-Type':'application/json','Content-Profile':route.schema,'Accept-Profile':route.schema},
          body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(8000)});
        if(!r.ok)throw Error('Canonical catalog RPC unavailable');
        const result=await r.json();
        if(collection==='products'&&id&&result===null)return json(res,404,{error:'Product not found'});
        return json(res,200,result);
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
