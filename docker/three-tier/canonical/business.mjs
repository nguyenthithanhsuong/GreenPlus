/** Narrow transaction pilot. No generic service-role RPC forwarding. */
import {validScope,UUID} from './contract.mjs';
export const BUSINESS_ROLE='greenplus_canonical_rpc';
export const BUSINESS_OPS=Object.freeze({checkout:{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_checkout'},'shipper-availability':{portal:'shipper',rpc:'gp_canonical_availability'},'delivery-publish':{portal:'shipper',rpc:'gp_canonical_publish_position'},'delivery-read':{portal:'client',permission:'customer.delivery.read',rpc:'gp_canonical_read_position'}});
const lit=s=>`'${s.replaceAll("'","''")}'`;
export function businessSql(databaseKey,schema){if(!validScope(databaseKey,schema))throw Error('Invalid business scope');const q=`"${schema}"`;const claims=`nullif(current_setting('request.jwt.claims',true),'')::jsonb`;const functions={gp_canonical_shipping:'',gp_canonical_checkout:'text,text,numeric,text,numeric,numeric',gp_canonical_availability:'boolean',gp_canonical_publish_position:'uuid,double precision,double precision',gp_canonical_read_position:'uuid'};
return `CREATE OR REPLACE FUNCTION ${q}.gp_canonical_actor(p_portal text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims};
BEGIN
 IF c IS NULL OR c->>'schema' IS DISTINCT FROM ${lit(schema)} OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR c->>'portal' IS DISTINCT FROM p_portal OR c->>'role' IS DISTINCT FROM '${BUSINESS_ROLE}' OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' OR coalesce(c->>'user_id','') !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Invalid business scope' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(c->>'store_id')::uuid AND status='active') OR NOT EXISTS(SELECT 1 FROM ${q}.users WHERE user_id=(c->>'user_id')::uuid AND status='active') THEN RAISE EXCEPTION 'Local identity or store projection missing' USING ERRCODE='42501'; END IF;
 RETURN c;
END $fn$;
REVOKE ALL ON FUNCTION ${q}.gp_canonical_actor(text) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE};
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_shipping() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v jsonb;
BEGIN SELECT jsonb_build_object('latitude',s.latitude,'longitude',s.longitude,'config',ss.shipping_config) INTO v FROM ${q}.stores s LEFT JOIN ${q}.store_settings ss ON ss.store_id=s.store_id WHERE s.store_id=(c->>'store_id')::uuid; RETURN v; END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_checkout(p_idempotency_key text,p_address text,p_fee numeric,p_note text,p_lat numeric,p_lon numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.checkout_cart_with_coordinates((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_idempotency_key,p_address,p_fee,p_note,'cod',p_lat,p_lon); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_availability(p_available boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper');
BEGIN RETURN ${q}.gp_set_shipper_availability((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_available); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_publish_position(p_order uuid,p_lat double precision,p_lon double precision) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper');
BEGIN IF NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid) THEN RAISE EXCEPTION 'Order outside tenant' USING ERRCODE='42501'; END IF; RETURN ${q}.gp_publish_delivery_position((c->>'user_id')::uuid,p_order,p_lat,p_lon); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_read_position(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN IF NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid AND user_id=(c->>'user_id')::uuid) THEN RAISE EXCEPTION 'Order outside tenant' USING ERRCODE='42501'; END IF; RETURN ${q}.gp_read_delivery_position((c->>'user_id')::uuid,p_order); END $fn$;
${Object.entries(functions).map(([f,args])=>`REVOKE ALL ON FUNCTION ${q}.${f}(${args}) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE};\nGRANT EXECUTE ON FUNCTION ${q}.${f}(${args}) TO ${BUSINESS_ROLE};`).join('\n')}`;}
export function businessPayload(op,body){if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid business payload');const allowed={checkout:['addressId','idempotencyKey','note'],'shipper-availability':['available'],'delivery-publish':['orderId','latitude','longitude'],'delivery-read':['orderId']}[op];if(!allowed||Object.keys(body).some(k=>!allowed.includes(k)))throw Error('Unexpected business field');if(op==='checkout'){if(!UUID.test(body.addressId??'')||typeof body.idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(body.idempotencyKey)||body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid checkout');return {addressId:body.addressId,p_idempotency_key:body.idempotencyKey,p_note:body.note??''};}if(op==='shipper-availability'){if(typeof body.available!=='boolean')throw Error('Invalid availability');return {p_available:body.available};}if(!UUID.test(body.orderId??''))throw Error('Invalid order');if(op==='delivery-read')return {p_order:body.orderId};if(typeof body.latitude!=='number'||typeof body.longitude!=='number'||!Number.isFinite(body.latitude)||!Number.isFinite(body.longitude)||Math.abs(body.latitude)>90||Math.abs(body.longitude)>180)throw Error('Invalid position');return {p_order:body.orderId,p_lat:body.latitude,p_lon:body.longitude};}
