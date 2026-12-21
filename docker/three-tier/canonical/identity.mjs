/** Independent identity/control-plane API: private PostgREST, narrowly granted role.
 * Only trusted server processes possess the identity gateway credential. Never browser access. */
import { createHash,createHmac,timingSafeEqual } from 'node:crypto';
import { UUID } from './contract.mjs';
export const CONTROL_SCHEMA='gp_control';
export const IDENTITY_TABLES=Object.freeze({users:['GET','HEAD','POST','PATCH'],roles:['GET','HEAD','POST','PATCH','DELETE'],permissions:['GET','HEAD'],role_permissions:['GET','HEAD'],platform_admins:['GET','HEAD'],stores:['GET','HEAD','POST','PATCH','DELETE'],store_members:['GET','HEAD','POST','PATCH','DELETE'],gp_sessions:['GET','HEAD','POST','PATCH'],gp_auth_challenges:['GET','HEAD','POST','DELETE'],gp_customer_addresses:['GET','HEAD']});
export const IDENTITY_RPCS=Object.freeze({gp_login_limit:'text',gp_use_totp:'uuid,text,bigint',gp_reset_password:'text,text,text',gp_write_address:'uuid,uuid,text,text,text,double precision,double precision,boolean',gp_admin_set_user_scope:'uuid,uuid,uuid,boolean,boolean',gp_admin_delete_user:'uuid',gp_admin_delete_store:'uuid'});
const userInsert=['role_id','store_id','name','email','password','phone','address','latitude','longitude','image_url','status','google_subject'];
const userPatch=['name','email','phone','address','image_url','password','status','self_locked','google_subject','mfa_secret','mfa_last_step','latitude','longitude'];
const validSecret=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
export function identityJwt(secret,now=Math.floor(Date.now()/1000)){if(!validSecret(secret))throw Error('Invalid identity signing key');const input=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'greenplus_identity_service',aud:'greenplus-canonical-identity',iat:now,exp:now+30});return input+'.'+createHmac('sha256',secret).update(input).digest('base64url');}
export function identitySql(){const q=CONTROL_SCHEMA,roles=['greenplus_identity_rest','greenplus_identity_anon','greenplus_identity_service'];return `BEGIN;
${roles.map(r=>`DO $role$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${r}') THEN CREATE ROLE ${r}; END IF; END $role$; ALTER ROLE ${r} ${r==='greenplus_identity_rest'?'LOGIN':'NOLOGIN'} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;`).join('\n')}
ALTER ROLE greenplus_identity_rest PASSWORD :'identity_password';
GRANT greenplus_identity_service,greenplus_identity_anon TO greenplus_identity_rest;
CREATE OR REPLACE FUNCTION ${q}.gp_admin_set_user_scope(p_user_id uuid,p_role_id uuid,p_store_id uuid,p_set_role boolean,p_set_store boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_role uuid; v_is_admin boolean := false;
BEGIN
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_id is required' USING ERRCODE='22023'; END IF;
 IF p_set_role THEN
  IF p_role_id IS NOT NULL THEN
   SELECT is_admin INTO v_is_admin FROM ${q}.roles WHERE role_id=p_role_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Role not found' USING ERRCODE='P0002'; END IF;
   IF v_is_admin IS TRUE AND NOT EXISTS(SELECT 1 FROM ${q}.platform_admins WHERE user_id=p_user_id) THEN
    RAISE EXCEPTION 'Platform admin escalation denied' USING ERRCODE='42501';
   END IF;
  END IF;
  UPDATE ${q}.users SET role_id=p_role_id WHERE user_id=p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
 END IF;
 IF p_set_store THEN
  UPDATE ${q}.users SET store_id=p_store_id WHERE user_id=p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_store_id IS NOT NULL THEN
   SELECT coalesce(p_role_id,u.role_id) INTO v_role FROM ${q}.users u WHERE u.user_id=p_user_id;
   IF v_role IS NOT NULL THEN
    INSERT INTO ${q}.store_members(store_id,user_id,role_id,status) VALUES(p_store_id,p_user_id,v_role,'active')
    ON CONFLICT(store_id,user_id) DO UPDATE SET role_id=EXCLUDED.role_id,status='active';
   END IF;
  END IF;
 END IF;
 RETURN EXISTS(SELECT 1 FROM ${q}.users WHERE user_id=p_user_id);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_admin_delete_user(p_user_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_deleted uuid;
BEGIN
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_id is required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM ${q}.platform_admins WHERE user_id=p_user_id) THEN
  RAISE EXCEPTION 'Cannot delete platform admin' USING ERRCODE='42501';
 END IF;
 DELETE FROM ${q}.gp_sessions WHERE user_id=p_user_id;
 DELETE FROM ${q}.store_members WHERE user_id=p_user_id;
 DELETE FROM ${q}.users WHERE user_id=p_user_id RETURNING user_id INTO v_deleted;
 RETURN v_deleted IS NOT NULL;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_admin_delete_store(p_store_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_deleted uuid; v_manager uuid;
BEGIN
 IF p_store_id IS NULL THEN RAISE EXCEPTION 'store_id is required' USING ERRCODE='22023'; END IF;
 SELECT manager_id INTO v_manager FROM ${q}.stores WHERE store_id=p_store_id;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM ${q}.users WHERE store_id=p_store_id AND user_id IS DISTINCT FROM v_manager) THEN
  RAISE EXCEPTION 'Store still has assigned staff' USING ERRCODE='23503';
 END IF;
 UPDATE ${q}.users u SET store_id=(
  SELECT sm.store_id FROM ${q}.store_members sm JOIN ${q}.stores st ON st.store_id=sm.store_id
  WHERE sm.user_id=u.user_id AND sm.store_id<>p_store_id AND sm.status='active' AND st.status='active'
  ORDER BY st.created_at ASC LIMIT 1
 ) WHERE u.store_id=p_store_id;
 UPDATE ${q}.audit_logs SET store_id=NULL WHERE store_id=p_store_id;
 DELETE FROM ${q}.gp_guest_quota WHERE store_id=p_store_id;
 DELETE FROM ${q}.store_members WHERE store_id=p_store_id;
 DELETE FROM ${q}.store_settings WHERE store_id=p_store_id;
 DELETE FROM ${q}.tenant_storage_registry WHERE store_id=p_store_id;
 DELETE FROM ${q}.stores WHERE store_id=p_store_id RETURNING store_id INTO v_deleted;
 RETURN v_deleted IS NOT NULL;
END $fn$;
REVOKE ALL ON SCHEMA ${q} FROM PUBLIC,anon,authenticated,service_role,${roles.join(',')};
REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM PUBLIC,anon,authenticated,service_role,${roles.join(',')};
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${q} FROM PUBLIC,anon,authenticated,service_role,${roles.join(',')};
GRANT USAGE ON SCHEMA ${q},extensions TO greenplus_identity_service;
${Object.entries(IDENTITY_TABLES).map(([t,methods])=>`ALTER TABLE ${q}.${t} ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gp_identity_service ON ${q}.${t};
CREATE POLICY gp_identity_service ON ${q}.${t} FOR ALL TO greenplus_identity_service USING (true) WITH CHECK (true);
${t==='roles'?`DROP POLICY IF EXISTS gp_identity_roles_guard ON ${q}.roles;\nCREATE POLICY gp_identity_roles_guard ON ${q}.roles AS RESTRICTIVE FOR ALL TO greenplus_identity_service USING (true) WITH CHECK (is_admin IS NOT TRUE OR lower(role_name)='admin');`:''}
GRANT SELECT ON ${q}.${t} TO greenplus_identity_service;
${t==='users'?`GRANT INSERT(${userInsert.join(',')}), UPDATE(${userPatch.join(',')}) ON ${q}.users TO greenplus_identity_service;`:methods.filter(m=>['POST','PATCH','DELETE'].includes(m)).map(m=>`GRANT ${{POST:'INSERT',PATCH:'UPDATE',DELETE:'DELETE'}[m]} ON ${q}.${t} TO greenplus_identity_service;`).join('\n')}`).join('\n')}
${Object.entries(IDENTITY_RPCS).map(([f,args])=>`GRANT EXECUTE ON FUNCTION ${q}.${f}(${args}) TO greenplus_identity_service;`).join('\n')}
NOTIFY pgrst, 'reload schema';
COMMIT;`;}
export function identityRequest(path,method){const m=/^\/v1\/identity\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(path);if(!m)throw Error('Unsupported identity endpoint');const [,rpc,name]=m;method=method.toUpperCase();if(rpc?method!=='POST'||!Object.hasOwn(IDENTITY_RPCS,name):!Object.hasOwn(IDENTITY_TABLES,name)||!IDENTITY_TABLES[name].includes(method))throw Error('Unsupported identity operation');return {rpc:!!rpc,name,path:(rpc?'rpc/':'')+name,method};}
// Existing GP sessions are persisted and revocable. Opaque token possession is
// checked against its SHA-256 hash and current portal/identity state, not a user supplied ID.
export async function canonicalActor({token,portal,storeId,permission,lookup,now=Date.now()}){
 if(typeof token!=='string'||token.length>4096||!/^gp(c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||!['admin','client','shipper'].includes(portal)||storeId&&!UUID.test(storeId))throw Error('Invalid session');
 const hash=createHash('sha256').update(token).digest('hex');
 const session=await lookup('gp_sessions',{select:'user_id,portal,expires_at,revoked_at',token_hash:`eq.${hash}`,portal:`eq.${portal}`,revoked_at:'is.null',limit:'2'});
 if(!Array.isArray(session)||session.length!==1||!UUID.test(session[0].user_id)||session[0].portal!==portal||session[0].revoked_at!==null||!(Date.parse(session[0].expires_at)>now))throw Error('Session denied');
 const userId=session[0].user_id,users=await lookup('users',{select:'user_id,status,role_id,roles(role_name,is_admin,is_manager,is_employee,is_shipper,is_customer)',user_id:`eq.${userId}`,limit:'2'});
 if(!Array.isArray(users)||users.length!==1||users[0].user_id!==userId||users[0].status!=='active')throw Error('Account denied');const user=users[0],role=Array.isArray(user.roles)?user.roles[0]:user.roles,roleName=String(role?.role_name??'').toLowerCase();
 const permitted={admin:['admin','manager','employee'],client:['customer','admin','manager'],shipper:['shipper','admin']};if(!permitted[portal].includes(roleName))throw Error('Portal denied');
 if(storeId){const stores=await lookup('stores',{select:'store_id,status',store_id:`eq.${storeId}`,status:'eq.active',limit:'2'});if(!Array.isArray(stores)||stores.length!==1||stores[0].store_id!==storeId||stores[0].status!=='active')throw Error('Store denied');}
 if(portal==='client'){if(permission&&!['customer.checkout','customer.delivery.read','customer.complaints'].includes(permission)||['customer.delivery.read','customer.complaints'].includes(permission)&&roleName!=='customer')throw Error('Permission denied');return {userId,role:roleName,storeId,platform:false};}
 if(roleName==='admin'){const admins=await lookup('platform_admins',{select:'user_id',user_id:`eq.${userId}`,limit:'2'});if(!Array.isArray(admins)||admins.length!==1||admins[0].user_id!==userId)throw Error('Platform membership required');return {userId,role:roleName,storeId,platform:true};}
 if(!storeId)throw Error('Store scope required');const memberships=await lookup('store_members',{select:'user_id,store_id,role_id,status',user_id:`eq.${userId}`,store_id:`eq.${storeId}`,status:'eq.active',limit:'2'});if(!Array.isArray(memberships)||memberships.length!==1||memberships[0].store_id!==storeId||memberships[0].user_id!==userId||memberships[0].status!=='active'||!UUID.test(memberships[0].role_id))throw Error('Membership denied');
 if(permission){const grants=await lookup('role_permissions',{select:'permissions(key)',role_id:`eq.${memberships[0].role_id}`,limit:'500'});if(!Array.isArray(grants)||!grants.some(g=>(Array.isArray(g.permissions)?g.permissions:[g.permissions]).some(p=>p?.key===permission)))throw Error('Permission denied');}
 return {userId,role:roleName,storeId,platform:false,roleId:memberships[0].role_id};
}
