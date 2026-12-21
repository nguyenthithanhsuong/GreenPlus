import { validDeliveryFix } from '../../../packages/location/delivery-fix.mjs';
/** Narrow transaction pilot. No generic service-role RPC forwarding. */
import {validScope,UUID} from './contract.mjs';
import {checkoutIntent} from '../../../packages/location/routed-checkout.mjs';
export const BUSINESS_ROLE='greenplus_canonical_rpc';
export const BUSINESS_OPS=Object.freeze({'shipping-quote':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_shipping'},checkout:{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_checkout'},'checkout-selected':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_checkout_selected'},'buy-now':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_buy_now'},'client-cart':{portal:'client',rpc:'gp_canonical_cart'},'shipper-availability-read':{portal:'shipper',rpc:'gp_canonical_availability_read'},'shipper-availability':{portal:'shipper',rpc:'gp_canonical_availability'},'dispatch-publish':{portal:'shipper',rpc:'gp_canonical_dispatch_fix'},'delivery-publish':{portal:'shipper',permission:'deliveries.view_assigned',rpc:'gp_canonical_publish_position'},'delivery-read':{portal:'client',permission:'customer.delivery.read',rpc:'gp_canonical_read_position'},'client-payment-history':{portal:'client',rpc:'gp_canonical_client_payment_history'},'client-payment-begin':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_begin_payment'},'client-order-note':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_client_order_note'},'client-order-cancel':{portal:'client',permission:'customer.checkout',rpc:'gp_canonical_client_order_cancel'},'client-orders':{portal:'client',rpc:'gp_canonical_client_orders'},'client-complaint-submit':{portal:'client',permission:'customer.complaints',rpc:'gp_canonical_client_complaint_submit'},'client-complaints':{portal:'client',permission:'customer.complaints',rpc:'gp_canonical_client_complaints'},'client-order-detail':{portal:'client',rpc:'gp_canonical_client_order_detail'},'shipper-deliveries':{portal:'shipper',permission:'deliveries.view_assigned',rpc:'gp_canonical_shipper_deliveries'},'delivery-status':{portal:'shipper',permission:'deliveries.view_assigned',rpc:'gp_canonical_delivery_status'},'shipper-delivery-detail':{portal:'shipper',permission:'deliveries.view_assigned',rpc:'gp_canonical_shipper_delivery_detail'},'admin-orders':{portal:'admin',permission:'orders.read',rpc:'gp_canonical_admin_orders'},'admin-order-detail':{portal:'admin',permission:'orders.read',rpc:'gp_canonical_admin_order_detail'},'admin-order-status':{portal:'admin',permission:'orders.update_status',rpc:'gp_canonical_admin_order_status'},'admin-dispatch-candidates':{portal:'admin',permission:'orders.assign',rpc:'gp_canonical_dispatch_candidates'},'admin-delivery-fleet':{portal:'admin',permission:'orders.assign',rpc:'gp_canonical_delivery_fleet'},'admin-deliveries':{portal:'admin',permission:'orders.read',rpc:'gp_canonical_admin_deliveries'},'admin-delivery-detail':{portal:'admin',permission:'orders.read',rpc:'gp_canonical_admin_delivery_detail'},'admin-delivery-shippers':{portal:'admin',permission:'orders.assign',rpc:'gp_canonical_admin_delivery_shippers'},'admin-delivery-assign':{portal:'admin',permission:'orders.assign',rpc:'gp_canonical_admin_delivery_assign'},'admin-delivery-status':{portal:'admin',permission:'orders.update_status',rpc:'gp_canonical_admin_delivery_status'}});
const lit=s=>`'${s.replaceAll("'","''")}'`;
export function businessSql(databaseKey,schema){if(!validScope(databaseKey,schema))throw Error('Invalid business scope');const q=`"${schema}"`;const claims=`nullif(current_setting('request.jwt.claims',true),'')::jsonb`;const functions={gp_canonical_routed_checkout:'jsonb',gp_canonical_shipping:'',gp_canonical_checkout:'text,text,numeric,text,numeric,numeric',gp_canonical_checkout_selected:'text,text,numeric,text,numeric,numeric,uuid[]',gp_canonical_buy_now:'text,text,numeric,text,numeric,numeric,uuid,integer,text',gp_canonical_cart:'text,uuid,integer,uuid,text',gp_canonical_availability_read:'',gp_canonical_availability:'boolean',gp_canonical_dispatch_fix:'double precision,double precision,double precision,timestamptz,boolean',gp_canonical_dispatch_candidates:'',gp_canonical_publish_position:'uuid,double precision,double precision,double precision,timestamptz,boolean',gp_canonical_read_position:'uuid',gp_canonical_client_payment_history:'',gp_canonical_begin_payment:'uuid,text,text',gp_canonical_client_order_note:'uuid,text',gp_canonical_client_order_cancel:'uuid,text',gp_canonical_client_orders:'',gp_canonical_client_complaint_submit:'uuid,text,text',gp_canonical_client_complaints:'',gp_canonical_client_order_detail:'uuid',gp_canonical_shipper_deliveries:'',gp_canonical_delivery_status:'uuid,text,text',gp_canonical_shipper_delivery_detail:'uuid',gp_canonical_admin_orders:'text,date,date',gp_canonical_admin_order_detail:'uuid',gp_canonical_admin_order_status:'uuid,text,text,uuid',gp_canonical_delivery_fleet:'',gp_canonical_admin_deliveries:'',gp_canonical_admin_delivery_detail:'uuid',gp_canonical_admin_delivery_shippers:'',gp_canonical_admin_delivery_assign:'uuid,uuid,text,uuid,text',gp_canonical_admin_delivery_status:'uuid,text,uuid,text',gp_canonical_sync_projection:'jsonb'};const readFunctions={gp_canonical_catalog_products:'text,uuid,text,numeric,numeric,text,integer,integer',gp_canonical_catalog_product:'uuid',gp_canonical_catalog_categories:'text'};
return `CREATE OR REPLACE FUNCTION ${q}.gp_canonical_actor(p_portal text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims};
BEGIN
 IF c IS NULL OR c->>'schema' IS DISTINCT FROM ${lit(schema)} OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR c->>'portal' IS DISTINCT FROM p_portal OR c->>'role' IS DISTINCT FROM '${BUSINESS_ROLE}' OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' OR coalesce(c->>'user_id','') !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Invalid business scope' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(c->>'store_id')::uuid AND status='active') OR NOT EXISTS(SELECT 1 FROM ${q}.users WHERE user_id=(c->>'user_id')::uuid AND status='active') THEN RAISE EXCEPTION 'Local identity or store projection missing' USING ERRCODE='42501'; END IF;
 RETURN c;
END $fn$;
REVOKE ALL ON FUNCTION ${q}.gp_canonical_actor(text) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE};
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_routed_checkout(p_request jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.gp_checkout_routed((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_request); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_shipping() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v jsonb;
BEGIN SELECT jsonb_build_object('latitude',s.latitude,'longitude',s.longitude,'config',ss.shipping_config) INTO v FROM ${q}.stores s LEFT JOIN ${q}.store_settings ss ON ss.store_id=s.store_id WHERE s.store_id=(c->>'store_id')::uuid; RETURN v; END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_checkout(p_idempotency_key text,p_address text,p_fee numeric,p_note text,p_lat numeric,p_lon numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.checkout_cart_with_coordinates((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_idempotency_key,p_address,p_fee,p_note,'cod',p_lat,p_lon); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_checkout_selected(p_idempotency_key text,p_address text,p_fee numeric,p_note text,p_lat numeric,p_lon numeric,p_item_ids uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v_user uuid := (c->>'user_id')::uuid; v_store uuid := (c->>'store_id')::uuid;
 v_cart uuid; v_temp uuid; v_time timestamptz; v_count integer; v_key text; v_hash text; v_saved_hash text; v_saved_order uuid; v_total numeric; v_result jsonb;
BEGIN
 IF p_item_ids IS NULL OR cardinality(p_item_ids)<1 OR cardinality(p_item_ids)>100 OR array_position(p_item_ids,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Invalid selected cart items' USING ERRCODE='22023';
 END IF;
 SELECT count(DISTINCT id) INTO v_count FROM unnest(p_item_ids) id;
 IF v_count<>cardinality(p_item_ids) THEN RAISE EXCEPTION 'Duplicate selected cart items' USING ERRCODE='22023'; END IF;
 IF p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' THEN RAISE EXCEPTION 'Invalid idempotency key' USING ERRCODE='22023'; END IF;
 v_key:=md5(p_idempotency_key||':selected:'||(SELECT string_agg(id::text,',' ORDER BY id) FROM unnest(p_item_ids) id));
 v_hash:=md5(pg_catalog.jsonb_build_object('address',btrim(p_address),'fee',p_fee,'note',NULLIF(btrim(coalesce(p_note,'')),''),'method','cod')::text);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text||':'||v_store::text,0));
 SELECT cr.order_id,cr.request_hash,o.total_amount INTO v_saved_order,v_saved_hash,v_total
  FROM ${q}.checkout_requests cr LEFT JOIN ${q}.orders o ON o.order_id=cr.order_id
  WHERE cr.user_id=v_user AND cr.store_id=v_store AND cr.idempotency_key=v_key FOR UPDATE OF cr;
 IF v_saved_order IS NOT NULL THEN
  IF v_saved_hash IS DISTINCT FROM v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different checkout details' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('order_id',v_saved_order,'status','pending','total_amount',v_total);
 END IF;
 SELECT ca.cart_id INTO v_cart FROM ${q}.carts ca
  WHERE ca.user_id=v_user AND ca.store_id=v_store AND EXISTS(SELECT 1 FROM ${q}.cart_items ci WHERE ci.cart_id=ca.cart_id AND ci.store_id=v_store)
  ORDER BY ca.updated_at DESC NULLS LAST,ca.created_at DESC,ca.cart_id LIMIT 1 FOR UPDATE OF ca;
 IF v_cart IS NULL THEN RAISE EXCEPTION 'Cart is empty' USING ERRCODE='22023'; END IF;
 SELECT count(*) INTO v_count FROM ${q}.cart_items ci
  WHERE ci.cart_id=v_cart AND ci.store_id=v_store AND ci.cart_item_id=ANY(p_item_ids);
 IF v_count<>cardinality(p_item_ids) THEN RAISE EXCEPTION 'Selected cart items not found' USING ERRCODE='P0002'; END IF;
 SELECT greatest(clock_timestamp()+interval '1 minute',coalesce(max(coalesce(updated_at,created_at)),clock_timestamp())+interval '1 minute')
  INTO v_time FROM ${q}.carts WHERE user_id=v_user AND store_id=v_store;
 INSERT INTO ${q}.carts(user_id,store_id,created_at,updated_at) VALUES(v_user,v_store,v_time,v_time) RETURNING cart_id INTO v_temp;
 INSERT INTO ${q}.cart_items(cart_id,store_id,product_id,quantity,note)
  SELECT v_temp,v_store,ci.product_id,ci.quantity,ci.note FROM ${q}.cart_items ci
  WHERE ci.cart_id=v_cart AND ci.store_id=v_store AND ci.cart_item_id=ANY(p_item_ids);
 v_result:=${q}.checkout_cart_with_coordinates(v_user,v_store,v_key,p_address,p_fee,p_note,'cod',p_lat,p_lon);
 DELETE FROM ${q}.cart_items WHERE cart_id=v_cart AND store_id=v_store AND cart_item_id=ANY(p_item_ids);
 DELETE FROM ${q}.carts WHERE cart_id=v_temp AND user_id=v_user AND store_id=v_store;
 RETURN v_result;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_buy_now(p_idempotency_key text,p_address text,p_fee numeric,p_note text,p_lat numeric,p_lon numeric,p_product uuid,p_quantity integer,p_item_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v_user uuid := (c->>'user_id')::uuid; v_store uuid := (c->>'store_id')::uuid;
 v_temp uuid; v_time timestamptz; v_key text; v_hash text; v_saved_hash text; v_saved_order uuid; v_total numeric; v_result jsonb;
BEGIN
 IF p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' OR p_product IS NULL OR p_quantity<1 OR p_quantity>999 OR p_item_note IS NOT NULL AND length(p_item_note)>250 THEN
  RAISE EXCEPTION 'Invalid buy-now request' USING ERRCODE='22023';
 END IF;
 v_key:=md5(p_idempotency_key||':buy-now:'||p_product::text||':'||p_quantity::text||':'||coalesce(p_item_note,''));
 v_hash:=md5(pg_catalog.jsonb_build_object('address',btrim(p_address),'fee',p_fee,'note',NULLIF(btrim(coalesce(p_note,'')),''),'method','cod')::text);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text||':'||v_store::text,0));
 SELECT cr.order_id,cr.request_hash,o.total_amount INTO v_saved_order,v_saved_hash,v_total
  FROM ${q}.checkout_requests cr LEFT JOIN ${q}.orders o ON o.order_id=cr.order_id
  WHERE cr.user_id=v_user AND cr.store_id=v_store AND cr.idempotency_key=v_key FOR UPDATE OF cr;
 IF v_saved_order IS NOT NULL THEN
  IF v_saved_hash IS DISTINCT FROM v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different checkout details' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('order_id',v_saved_order,'status','pending','total_amount',v_total);
 END IF;
 SELECT greatest(clock_timestamp()+interval '1 minute',coalesce(max(coalesce(updated_at,created_at)),clock_timestamp())+interval '1 minute')
  INTO v_time FROM ${q}.carts WHERE user_id=v_user AND store_id=v_store;
 INSERT INTO ${q}.carts(user_id,store_id,created_at,updated_at) VALUES(v_user,v_store,v_time,v_time) RETURNING cart_id INTO v_temp;
 INSERT INTO ${q}.cart_items(cart_id,store_id,product_id,quantity,note) VALUES(v_temp,v_store,p_product,p_quantity,nullif(trim(coalesce(p_item_note,'')),''));
 v_result:=${q}.checkout_cart_with_coordinates(v_user,v_store,v_key,p_address,p_fee,p_note,'cod',p_lat,p_lon);
 DELETE FROM ${q}.carts WHERE cart_id=v_temp AND user_id=v_user AND store_id=v_store;
 RETURN v_result;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_catalog_products(p_keyword text,p_category_id uuid,p_certification text,p_min_price numeric,p_max_price numeric,p_sort text,p_page integer,p_limit integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims}; v_items jsonb; v_total integer;
BEGIN
 IF c IS NULL OR c->>'role' IS DISTINCT FROM 'greenplus_canonical_read' OR c->>'schema' IS DISTINCT FROM ${lit(schema)}
  OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$'
  OR p_sort NOT IN ('newest','price_asc','price_desc') OR p_page<1 OR p_page>100000 OR p_limit<1 OR p_limit>100
  OR p_keyword IS NOT NULL AND length(p_keyword)>150 OR p_certification IS NOT NULL AND length(p_certification)>255 THEN
  RAISE EXCEPTION 'Invalid catalog request' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(c->>'store_id')::uuid AND status='active') THEN
  RAISE EXCEPTION 'Store unavailable' USING ERRCODE='42501';
 END IF;
 WITH products AS (
  SELECT p.product_id,p.category_id,p.name,p.description,p.unit,p.image_url,p.created_at,
   cat.name AS category_name,
   (SELECT s.certificate FROM ${q}.batches b LEFT JOIN ${q}.suppliers s ON s.supplier_id=b.supplier_id AND s.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY b.harvest_date DESC,b.batch_id LIMIT 1) AS certification,
   (SELECT px.price FROM ${q}.batches b JOIN ${q}.prices px ON px.batch_id=b.batch_id AND px.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY px.date DESC,px.created_at DESC,px.price_id LIMIT 1) AS price,
   coalesce((SELECT sum(i.quantity_available)::integer FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id AND b.status='available'
     AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0),0) AS available_quantity,
   (SELECT min(b.expire_date)::text FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id AND b.status='available'
     AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0) AS nearest_expire_date,
   (SELECT round(avg(r.rating)::numeric,1) FROM ${q}.reviews r WHERE r.product_id=p.product_id AND r.store_id=p.store_id AND r.rating>0) AS rating_average,
   (SELECT count(*)::integer FROM ${q}.reviews r WHERE r.product_id=p.product_id AND r.store_id=p.store_id AND r.rating>0) AS review_count
  FROM ${q}.products p LEFT JOIN ${q}.categories cat ON cat.category_id=p.category_id AND cat.store_id=p.store_id
  WHERE p.store_id=(c->>'store_id')::uuid AND p.status='active'
 ), filtered AS (
  SELECT * FROM products
  WHERE (p_keyword IS NULL OR position(lower(trim(p_keyword)) in lower(name))>0)
   AND (p_category_id IS NULL OR category_id=p_category_id)
   AND (p_certification IS NULL OR lower(coalesce(certification,''))=lower(trim(p_certification)))
   AND (p_min_price IS NULL OR price>=p_min_price)
   AND (p_max_price IS NULL OR price<=p_max_price)
 )
 SELECT count(*)::integer INTO v_total FROM filtered;
 WITH products AS (
  SELECT p.product_id,p.category_id,p.name,p.description,p.unit,p.image_url,p.created_at,
   cat.name AS category_name,
   (SELECT s.certificate FROM ${q}.batches b LEFT JOIN ${q}.suppliers s ON s.supplier_id=b.supplier_id AND s.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY b.harvest_date DESC,b.batch_id LIMIT 1) AS certification,
   (SELECT px.price FROM ${q}.batches b JOIN ${q}.prices px ON px.batch_id=b.batch_id AND px.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY px.date DESC,px.created_at DESC,px.price_id LIMIT 1) AS price,
   coalesce((SELECT sum(i.quantity_available)::integer FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id AND b.status='available'
     AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0),0) AS available_quantity,
   (SELECT min(b.expire_date)::text FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
    WHERE b.product_id=p.product_id AND b.store_id=p.store_id AND b.status='available'
     AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0) AS nearest_expire_date,
   (SELECT round(avg(r.rating)::numeric,1) FROM ${q}.reviews r WHERE r.product_id=p.product_id AND r.store_id=p.store_id AND r.rating>0) AS rating_average,
   (SELECT count(*)::integer FROM ${q}.reviews r WHERE r.product_id=p.product_id AND r.store_id=p.store_id AND r.rating>0) AS review_count
  FROM ${q}.products p LEFT JOIN ${q}.categories cat ON cat.category_id=p.category_id AND cat.store_id=p.store_id
  WHERE p.store_id=(c->>'store_id')::uuid AND p.status='active'
 ), filtered AS (
  SELECT * FROM products
  WHERE (p_keyword IS NULL OR position(lower(trim(p_keyword)) in lower(name))>0)
   AND (p_category_id IS NULL OR category_id=p_category_id)
   AND (p_certification IS NULL OR lower(coalesce(certification,''))=lower(trim(p_certification)))
   AND (p_min_price IS NULL OR price>=p_min_price)
   AND (p_max_price IS NULL OR price<=p_max_price)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('productId',product_id,'name',name,'unit',nullif(trim(unit),''),
  'description',description,'imageUrl',image_url,'categoryId',category_id,'categoryName',category_name,
  'certification',certification,'price',price,'isAvailable',available_quantity>0,'availableQuantity',available_quantity,
  'nearestExpireDate',nearest_expire_date,'canPurchase',available_quantity>0 AND price IS NOT NULL AND price>0,
  'ratingAverage',rating_average,'reviewCount',review_count,'createdAt',created_at)
  ORDER BY CASE WHEN p_sort='newest' THEN created_at END DESC NULLS LAST,
   CASE WHEN p_sort='price_asc' THEN price END ASC NULLS LAST,
   CASE WHEN p_sort='price_desc' THEN price END DESC NULLS LAST,created_at DESC,product_id)
  ,'[]'::jsonb) INTO v_items
 FROM (SELECT * FROM filtered ORDER BY CASE WHEN p_sort='newest' THEN created_at END DESC NULLS LAST,
   CASE WHEN p_sort='price_asc' THEN price END ASC NULLS LAST,
   CASE WHEN p_sort='price_desc' THEN price END DESC NULLS LAST,created_at DESC,product_id
  OFFSET (p_page-1)*p_limit LIMIT p_limit) page_rows;
 RETURN jsonb_build_object('page',p_page,'limit',p_limit,'total',v_total,'items',v_items);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_catalog_product(p_product uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims}; p ${q}.products%ROWTYPE; v jsonb; v_price numeric; v_supplier jsonb; v_batches jsonb;
 v_total integer; v_available integer; v_reserved integer; v_sellable boolean; v_expired boolean; v_category text;
BEGIN
 IF c IS NULL OR c->>'role' IS DISTINCT FROM 'greenplus_canonical_read' OR c->>'schema' IS DISTINCT FROM ${lit(schema)}
  OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' THEN
  RAISE EXCEPTION 'Invalid catalog scope' USING ERRCODE='42501';
 END IF;
 SELECT * INTO p FROM ${q}.products WHERE product_id=p_product AND store_id=(c->>'store_id')::uuid AND status='active';
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT name INTO v_category FROM ${q}.categories WHERE category_id=p.category_id AND store_id=p.store_id;
 SELECT px.price INTO v_price FROM ${q}.batches b JOIN ${q}.prices px ON px.batch_id=b.batch_id AND px.store_id=b.store_id
  WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY px.date DESC,px.created_at DESC,px.price_id LIMIT 1;
 SELECT jsonb_build_object('id',s.supplier_id,'certification',s.certificate) INTO v_supplier FROM ${q}.batches b
  LEFT JOIN ${q}.suppliers s ON s.supplier_id=b.supplier_id AND s.store_id=b.store_id
  WHERE b.product_id=p.product_id AND b.store_id=p.store_id ORDER BY b.harvest_date DESC,b.batch_id LIMIT 1;
 SELECT coalesce(jsonb_agg(jsonb_build_object('batchId',b.batch_id,'status',CASE WHEN b.status IN ('available','expired','sold_out') THEN b.status ELSE 'sold_out' END,
   'expireDate',b.expire_date,'quantity',b.quantity,'available',coalesce(i.quantity_available,0),'reserved',coalesce(i.quantity_reserved,0),
   'isSellable',b.status='available' AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND coalesce(i.quantity_available,0)>0)
   ORDER BY b.expire_date,b.batch_id),'[]'::jsonb),
  coalesce(sum(b.quantity),0)::integer,coalesce(sum(i.quantity_reserved),0)::integer,
  coalesce(sum(i.quantity_available) FILTER(WHERE b.status='available' AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0),0)::integer,
  coalesce(bool_or(b.status='available' AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0),false),
  coalesce(bool_or(b.status='expired'),false)
 INTO v_batches,v_total,v_reserved,v_available,v_sellable,v_expired
 FROM ${q}.batches b LEFT JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
 WHERE b.product_id=p.product_id AND b.store_id=p.store_id;
 RETURN jsonb_build_object('productId',p.product_id,'name',p.name,'unit',nullif(trim(p.unit),''),
  'description',p.description,'nutrition',p.nutrition,'images',CASE WHEN p.image_url IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p.image_url) END,
  'availablePrice',v_price,'category',jsonb_build_object('id',p.category_id,'name',v_category),
  'inventory',jsonb_build_object('status',CASE WHEN v_sellable THEN 'in_stock' WHEN v_expired THEN 'expired' ELSE 'out_of_stock' END,
   'totalQuantity',v_total,'totalAvailable',v_available,'totalReserved',v_reserved,'hasSellableBatch',v_sellable),
  'batches',v_batches,'supplier',coalesce(v_supplier,jsonb_build_object('id',NULL,'certification',NULL)));
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_catalog_categories(p_sort text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims}; v_items jsonb; v_total integer;
BEGIN
 IF c IS NULL OR c->>'role' IS DISTINCT FROM 'greenplus_canonical_read' OR c->>'schema' IS DISTINCT FROM ${lit(schema)}
  OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$'
  OR p_sort NOT IN ('name_asc','name_desc','newest') THEN RAISE EXCEPTION 'Invalid category scope' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(c->>'store_id')::uuid AND status='active') THEN
  RAISE EXCEPTION 'Store unavailable' USING ERRCODE='42501';
 END IF;
 SELECT count(*)::integer INTO v_total FROM ${q}.categories WHERE store_id=(c->>'store_id')::uuid AND trim(name)<>'';
 SELECT coalesce(jsonb_agg(jsonb_build_object('categoryId',category_id,'name',name,'description',description,'imageUrl',image_url)
  ORDER BY CASE WHEN p_sort='name_asc' THEN lower(name) END ASC,
   CASE WHEN p_sort='name_desc' THEN lower(name) END DESC,CASE WHEN p_sort='newest' THEN created_at END DESC,category_id)
  ,'[]'::jsonb) INTO v_items FROM ${q}.categories WHERE store_id=(c->>'store_id')::uuid AND trim(name)<>'';
 RETURN jsonb_build_object('total',v_total,'items',v_items);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_cart(p_action text,p_product uuid,p_quantity integer,p_item uuid,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v_cart uuid; v_item uuid; v_stock integer; v_items jsonb; v_total numeric; v_original numeric;
BEGIN
 IF p_action NOT IN ('read','add','set','remove','note') OR (p_action='add' AND (p_product IS NULL OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>999)) OR
  (p_action='set' AND (p_product IS NULL OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>999)) OR
  (p_action='remove' AND p_product IS NULL) OR (p_action='note' AND (p_item IS NULL AND p_product IS NULL OR p_note IS NOT NULL AND length(p_note)>255)) THEN
  RAISE EXCEPTION 'Invalid cart request' USING ERRCODE='22023';
 END IF;
 SELECT cart_id INTO v_cart FROM ${q}.carts ca WHERE ca.user_id=(c->>'user_id')::uuid AND ca.store_id=(c->>'store_id')::uuid
 ORDER BY CASE WHEN EXISTS(SELECT 1 FROM ${q}.cart_items ci WHERE ci.cart_id=ca.cart_id AND ci.store_id=ca.store_id) THEN 0 ELSE 1 END,
  ca.updated_at DESC NULLS LAST,ca.created_at DESC,ca.cart_id LIMIT 1 FOR UPDATE;
 IF v_cart IS NULL THEN
  INSERT INTO ${q}.carts(user_id,store_id) VALUES((c->>'user_id')::uuid,(c->>'store_id')::uuid) RETURNING cart_id INTO v_cart;
 END IF;
 IF p_action IN ('add','set') THEN
  SELECT coalesce(sum(i.quantity_available),0)::integer INTO v_stock
  FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
  WHERE b.product_id=p_product AND b.store_id=(c->>'store_id')::uuid AND b.status='available'
   AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0
   AND EXISTS(SELECT 1 FROM ${q}.products p WHERE p.product_id=p_product AND p.store_id=(c->>'store_id')::uuid AND p.status='active');
  IF NOT EXISTS(SELECT 1 FROM ${q}.products p WHERE p.product_id=p_product AND p.store_id=(c->>'store_id')::uuid AND p.status='active') THEN
   RAISE EXCEPTION 'Product not found' USING ERRCODE='P0002';
  END IF;
  IF v_stock=0 THEN RAISE EXCEPTION 'Product out of stock' USING ERRCODE='22023'; END IF;
  IF p_quantity>v_stock THEN RAISE EXCEPTION 'Quantity exceeds available stock' USING ERRCODE='22023'; END IF;
  SELECT cart_item_id INTO v_item FROM ${q}.cart_items WHERE cart_id=v_cart AND store_id=(c->>'store_id')::uuid AND product_id=p_product
   ORDER BY created_at DESC NULLS LAST,cart_item_id LIMIT 1 FOR UPDATE;
  IF p_action='add' AND v_item IS NOT NULL THEN
   IF (SELECT quantity FROM ${q}.cart_items WHERE cart_item_id=v_item)+p_quantity>v_stock THEN
    RAISE EXCEPTION 'Quantity exceeds available stock' USING ERRCODE='22023';
   END IF;
   UPDATE ${q}.cart_items SET quantity=quantity+p_quantity WHERE cart_item_id=v_item AND cart_id=v_cart AND store_id=(c->>'store_id')::uuid;
  ELSIF p_action='set' THEN
   IF v_item IS NULL THEN RAISE EXCEPTION 'Cart item not found' USING ERRCODE='P0002'; END IF;
   UPDATE ${q}.cart_items SET quantity=p_quantity WHERE cart_item_id=v_item AND cart_id=v_cart AND store_id=(c->>'store_id')::uuid;
  ELSE
   INSERT INTO ${q}.cart_items(cart_id,store_id,product_id,quantity) VALUES(v_cart,(c->>'store_id')::uuid,p_product,p_quantity);
  END IF;
  UPDATE ${q}.carts SET updated_at=now() WHERE cart_id=v_cart AND store_id=(c->>'store_id')::uuid;
 ELSIF p_action='remove' THEN
  DELETE FROM ${q}.cart_items WHERE cart_id=v_cart AND store_id=(c->>'store_id')::uuid AND product_id=p_product;
  UPDATE ${q}.carts SET updated_at=now() WHERE cart_id=v_cart AND store_id=(c->>'store_id')::uuid;
 ELSIF p_action='note' THEN
  SELECT cart_item_id INTO v_item FROM ${q}.cart_items WHERE cart_id=v_cart AND store_id=(c->>'store_id')::uuid
   AND (p_item IS NOT NULL AND cart_item_id=p_item OR p_item IS NULL AND product_id=p_product)
   ORDER BY created_at DESC NULLS LAST,cart_item_id LIMIT 1 FOR UPDATE;
  IF v_item IS NULL THEN RAISE EXCEPTION 'Cart item not found' USING ERRCODE='P0002'; END IF;
  UPDATE ${q}.cart_items SET note=nullif(trim(coalesce(p_note,'')),'') WHERE cart_item_id=v_item AND cart_id=v_cart AND store_id=(c->>'store_id')::uuid;
 END IF;
 WITH lines AS (
  SELECT ci.cart_item_id,ci.cart_id,ci.product_id,ci.quantity,ci.note,p.name,p.unit,p.image_url,
   pr.price AS original_price,
   coalesce((SELECT max(pm.discount_value) FROM ${q}.promotions pm
    WHERE pm.store_id=(c->>'store_id')::uuid AND pm.product_id=ci.product_id AND pm.status='active'
     AND pm.discount_type='percentage' AND pm.start_at<=now() AND pm.end_at>now() AND pm.discount_value BETWEEN 0 AND 100
     AND (pm.scope='product' OR (pm.scope='batch' AND pm.batch_id=(
      SELECT b.batch_id FROM ${q}.batches b JOIN ${q}.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
      WHERE b.product_id=ci.product_id AND b.store_id=(c->>'store_id')::uuid AND b.status='available'
       AND b.expire_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND i.quantity_available>0
      ORDER BY b.expire_date,b.batch_id LIMIT 1
     )))),0) AS discount_percent
  FROM ${q}.cart_items ci JOIN ${q}.products p ON p.product_id=ci.product_id AND p.store_id=(c->>'store_id')::uuid
  LEFT JOIN LATERAL (
   SELECT px.price FROM ${q}.batches b JOIN ${q}.prices px ON px.batch_id=b.batch_id AND px.store_id=b.store_id
   WHERE b.product_id=ci.product_id AND b.store_id=(c->>'store_id')::uuid
   ORDER BY px.date DESC LIMIT 1
  ) pr ON true
  WHERE ci.cart_id=v_cart AND ci.store_id=(c->>'store_id')::uuid
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('cart_item_id',cart_item_id,'cart_id',cart_id,'product_id',product_id,
   'product_name',coalesce(name,'Unknown product'),'product_unit',nullif(trim(unit),''),'product_image_url',image_url,
   'quantity',quantity,'note',note,'original_price',original_price,'discount_percent',discount_percent,
   'product_price',CASE WHEN original_price IS NULL THEN NULL ELSE round(original_price*(1-discount_percent/100),2) END,
   'subtotal',CASE WHEN original_price IS NULL THEN 0 ELSE round(original_price*(1-discount_percent/100),2)*quantity END)
   ORDER BY cart_item_id),'[]'::jsonb),
  coalesce(sum(CASE WHEN original_price IS NULL THEN 0 ELSE round(original_price*(1-discount_percent/100),2)*quantity END),0),
  coalesce(sum(coalesce(original_price,0)*quantity),0)
 INTO v_items,v_total,v_original FROM lines;
 RETURN jsonb_build_object('user_id',c->>'user_id','cart_id',v_cart,'items',v_items,'original_cart_total',v_original,
  'discount_total',greatest(0,round(v_original-v_total,2)),'cart_total',v_total);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_availability_read() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper'); result jsonb;
BEGIN
 SELECT jsonb_build_object('available',a.available,'updated_at',a.updated_at) INTO result
 FROM ${q}.gp_shipper_availability a
 WHERE a.user_id=(c->>'user_id')::uuid AND a.store_id=(c->>'store_id')::uuid;
 RETURN coalesce(result,jsonb_build_object('available',false,'updated_at',null));
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_availability(p_available boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper');
BEGIN RETURN ${q}.gp_set_shipper_availability((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_available); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_dispatch_fix(p_lat double precision,p_lon double precision,p_accuracy double precision,p_captured_at timestamptz,p_stop boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper');
BEGIN RETURN ${q}.gp_write_dispatch_fix((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_lat,p_lon,p_accuracy,p_captured_at,p_stop); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_dispatch_candidates() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin');
BEGIN RETURN ${q}.gp_staff_dispatch_candidates((c->>'user_id')::uuid,(c->>'store_id')::uuid); END $fn$;
DROP FUNCTION IF EXISTS ${q}.gp_canonical_publish_position(uuid,double precision,double precision);
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_publish_position(p_order uuid,p_lat double precision,p_lon double precision,p_accuracy double precision,p_captured_at timestamptz,p_stop boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper');
BEGIN IF NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid) THEN RAISE EXCEPTION 'Order outside tenant' USING ERRCODE='42501'; END IF; RETURN ${q}.gp_write_delivery_fix((c->>'user_id')::uuid,p_order,p_lat,p_lon,p_accuracy,p_captured_at,p_stop); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_read_position(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN IF NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid AND user_id=(c->>'user_id')::uuid) THEN RAISE EXCEPTION 'Order outside tenant' USING ERRCODE='42501'; END IF; RETURN ${q}.gp_read_delivery_position((c->>'user_id')::uuid,p_order); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_payment_history() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(x.row_data ORDER BY x.payment_date DESC NULLS LAST,x.payment_id),'[]'::jsonb) INTO v FROM (
  SELECT p.payment_id,p.payment_date,jsonb_build_object('payment_id',p.payment_id,'order_id',o.order_id,'order_date',o.order_date,
   'order_status',o.status,'payment_method',p.method,'payment_status',p.status,'amount',p.amount,
   'transaction_id',p.transaction_id,'payment_date',p.payment_date) AS row_data
  FROM ${q}.payments p JOIN ${q}.orders o ON o.order_id=p.order_id AND o.store_id=p.store_id
  WHERE o.store_id=(c->>'store_id')::uuid AND o.user_id=(c->>'user_id')::uuid
  ORDER BY p.payment_date DESC NULLS LAST,p.payment_id LIMIT 500
 ) x;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_begin_payment(p_order uuid,p_provider text,p_request_key text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN
 RETURN ${q}.gp_begin_online_payment(p_order,(c->>'user_id')::uuid,(c->>'store_id')::uuid,p_provider,p_request_key);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_order_note(p_order uuid,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); o ${q}.orders%ROWTYPE;
BEGIN
 IF p_note IS NULL OR length(p_note)>2000 THEN RAISE EXCEPTION 'Invalid order note' USING ERRCODE='22023'; END IF;
 SELECT * INTO o FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid AND user_id=(c->>'user_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF o.status NOT IN ('pending','confirmed') THEN RETURN jsonb_build_object('error','invalid_transition'); END IF;
 UPDATE ${q}.orders SET note=nullif(btrim(p_note),''),updated_at=now() WHERE order_id=o.order_id AND store_id=o.store_id AND user_id=o.user_id;
 RETURN jsonb_build_object('order_id',o.order_id,'message','Order updated successfully');
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_order_cancel(p_order uuid,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.gp_cancel_reserved_order(p_order,(c->>'store_id')::uuid,(c->>'user_id')::uuid,p_note,false); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_complaint_submit(p_order uuid,p_type text,p_description text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.gp_submit_complaint((c->>'store_id')::uuid,(c->>'user_id')::uuid,p_order,p_type,p_description); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_complaints() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client');
BEGIN RETURN ${q}.gp_list_complaints((c->>'store_id')::uuid,(c->>'user_id')::uuid); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_orders() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); v jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(x.row_data ORDER BY x.created_at DESC NULLS LAST),'[]'::jsonb) INTO v
 FROM (
  SELECT o.created_at,jsonb_build_object('order_id',o.order_id,'order_date',o.order_date,'status',o.status,
   'status_label',CASE o.status WHEN 'pending' THEN 'Pending' WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'preparing' THEN 'Processing' WHEN 'delivering' THEN 'Shipping' WHEN 'completed' THEN 'Delivered'
    WHEN 'cancelled' THEN 'Cancelled' ELSE 'Pending' END,
   'total_amount',o.total_amount,'delivery_address',o.delivery_address,'delivery_fee',o.delivery_fee,
   'note',o.note,'created_at',o.created_at,
   'preview_images',coalesce((SELECT jsonb_agg(i.image_url) FROM (
     SELECT DISTINCT p.image_url FROM ${q}.order_items oi JOIN ${q}.products p ON p.product_id=oi.product_id AND p.store_id=(c->>'store_id')::uuid
     WHERE oi.order_id=o.order_id AND oi.store_id=(c->>'store_id')::uuid AND p.image_url IS NOT NULL LIMIT 3
    ) i),'[]'::jsonb),
   'preview_items',coalesce((SELECT jsonb_agg(i.item_data) FROM (
     SELECT jsonb_build_object('product_id',oi.product_id,'product_name',p.name,'image_url',p.image_url,
      'quantity',oi.quantity,'price',oi.price) AS item_data
     FROM ${q}.order_items oi LEFT JOIN ${q}.products p ON p.product_id=oi.product_id AND p.store_id=(c->>'store_id')::uuid
     WHERE oi.order_id=o.order_id AND oi.store_id=(c->>'store_id')::uuid
     ORDER BY oi.order_item_id LIMIT 3
    ) i),'[]'::jsonb),
   'item_count',(SELECT count(*) FROM ${q}.order_items oi WHERE oi.order_id=o.order_id AND oi.store_id=(c->>'store_id')::uuid)
  ) AS row_data
  FROM ${q}.orders o WHERE o.user_id=(c->>'user_id')::uuid AND o.store_id=(c->>'store_id')::uuid
  ORDER BY o.created_at DESC NULLS LAST LIMIT 100
 ) x;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_client_order_detail(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('client'); o ${q}.orders%ROWTYPE; v jsonb;
BEGIN
 SELECT * INTO o FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid AND user_id=(c->>'user_id')::uuid;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT jsonb_build_object('order_id',o.order_id,'user_id',o.user_id,'order_date',o.order_date,'order_status',o.status,
  'order_status_label',CASE o.status WHEN 'pending' THEN 'Pending' WHEN 'confirmed' THEN 'Confirmed'
   WHEN 'preparing' THEN 'Processing' WHEN 'delivering' THEN 'Shipping' WHEN 'completed' THEN 'Delivered'
   WHEN 'cancelled' THEN 'Cancelled' ELSE 'Pending' END,
  'shipping_status',coalesce((SELECT d.status FROM ${q}.deliveries d WHERE d.order_id=o.order_id AND d.store_id=o.store_id LIMIT 1),'unknown'),
  'payment_status',coalesce((SELECT CASE WHEN o.status='cancelled' AND p.status IN ('failed','pending') THEN 'cancelled' ELSE p.status END
    FROM ${q}.payments p WHERE p.order_id=o.order_id AND p.store_id=o.store_id LIMIT 1),'unknown'),
  'payment_method',coalesce((SELECT p.method FROM ${q}.payments p WHERE p.order_id=o.order_id AND p.store_id=o.store_id LIMIT 1),'unknown'),
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('order_item_id',oi.order_item_id,'product_id',oi.product_id,
    'batch_id',oi.batch_id,'quantity',oi.quantity,'price',oi.price,'product_name',p.name,
    'product_image_url',p.image_url,'note',oi.note) ORDER BY oi.order_item_id)
   FROM ${q}.order_items oi LEFT JOIN ${q}.products p ON p.product_id=oi.product_id AND p.store_id=o.store_id
   WHERE oi.order_id=o.order_id AND oi.store_id=o.store_id),'[]'::jsonb),
  'total_amount',o.total_amount,'delivery_address',o.delivery_address,'delivery_fee',o.delivery_fee,'note',o.note)
 INTO v;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_shipper_deliveries() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper'); v jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(x.row_data ORDER BY x.order_date DESC NULLS LAST,x.delivery_id DESC),'[]'::jsonb) INTO v
 FROM (
  SELECT d.delivery_id,d.order_id,o.order_date,
   jsonb_build_object('delivery_id',d.delivery_id,'order_id',d.order_id,'employee_id',d.employee_id,'store_id',d.store_id,
    'status',d.status,'pickup_time',d.pickup_time,'delivery_time',d.delivery_time,
    'orders',jsonb_build_object('order_date',o.order_date,'delivery_address',o.delivery_address,
     'delivery_latitude',o.delivery_latitude,'delivery_longitude',o.delivery_longitude,
     'total_amount',o.total_amount,'store_id',o.store_id,'users',jsonb_build_object('name',u.name,'phone',u.phone))) AS row_data
  FROM ${q}.deliveries d
  JOIN ${q}.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
  LEFT JOIN ${q}.users u ON u.user_id=o.user_id
  WHERE d.store_id=(c->>'store_id')::uuid AND d.employee_id=(c->>'user_id')::uuid
  ORDER BY o.order_date DESC NULLS LAST,d.delivery_id DESC LIMIT 100
 ) x;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_shipper_delivery_detail(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper'); d ${q}.deliveries%ROWTYPE; o ${q}.orders%ROWTYPE; s ${q}.stores%ROWTYPE;
 customer_name text; customer_phone text; coordinate_conflict boolean;
BEGIN
 SELECT x.* INTO d FROM ${q}.deliveries x JOIN ${q}.orders ord ON ord.order_id=x.order_id AND ord.store_id=x.store_id
 WHERE x.order_id=p_order AND x.store_id=(c->>'store_id')::uuid AND x.employee_id=(c->>'user_id')::uuid;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT * INTO o FROM ${q}.orders WHERE order_id=d.order_id AND store_id=d.store_id;
 SELECT * INTO s FROM ${q}.stores WHERE store_id=d.store_id AND status='active';
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT u.name,u.phone INTO customer_name,customer_phone FROM ${q}.users u WHERE u.user_id=o.user_id;
 SELECT EXISTS(
  SELECT 1 FROM ${q}.stores other
  WHERE other.store_id IS DISTINCT FROM s.store_id
   AND other.latitude IS NOT DISTINCT FROM s.latitude
   AND other.longitude IS NOT DISTINCT FROM s.longitude
   AND lower(regexp_replace(trim(concat_ws(', ',other.address,other.ward,other.district,other.city)),'\\s+',' ','g')) IS DISTINCT FROM
       lower(regexp_replace(trim(concat_ws(', ',s.address,s.ward,s.district,s.city)),'\\s+',' ','g'))
 ) INTO coordinate_conflict;
 RETURN jsonb_build_object('orderId',d.order_id,'status',d.status,'customerName',coalesce(customer_name,'Khách hàng'),
  'customerPhone',customer_phone,'storePhone',s.phone,'note',o.note,'totalAmount',o.total_amount,'storeId',d.store_id,
  'store',jsonb_build_object('store_id',s.store_id,'name',s.name,'phone',s.phone,'address',s.address,'ward',s.ward,
   'district',s.district,'city',s.city,'latitude',s.latitude,'longitude',s.longitude),
  'coordinateConflict',coordinate_conflict,'deliveryAddress',coalesce(o.delivery_address,''),
  'dropoffLatitude',o.delivery_latitude,'dropoffLongitude',o.delivery_longitude);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_delivery_fleet() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin');
BEGIN RETURN ${q}.gp_staff_delivery_locations((c->>'user_id')::uuid,(c->>'store_id')::uuid); END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_deliveries() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); v jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(x.row_data ORDER BY x.order_date DESC NULLS LAST,x.delivery_id DESC),'[]'::jsonb) INTO v
 FROM (
  SELECT d.delivery_id,d.order_id,o.order_date,
   jsonb_build_object('delivery_id',d.delivery_id,'order_id',d.order_id,'employee_id',d.employee_id,
    'status',d.status,'pickup_time',d.pickup_time,'delivery_time',d.delivery_time,'note',d.note,
    'orders',jsonb_build_object('order_date',o.order_date,'total_amount',o.total_amount,'delivery_address',o.delivery_address,
     'users',jsonb_build_object('name',customer.name,'phone',customer.phone)),
    'users',jsonb_build_object('name',shipper.name,'phone',shipper.phone)) AS row_data
  FROM ${q}.deliveries d
  JOIN ${q}.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
  LEFT JOIN ${q}.users customer ON customer.user_id=o.user_id
  LEFT JOIN ${q}.users shipper ON shipper.user_id=d.employee_id
  WHERE d.store_id=(c->>'store_id')::uuid
  ORDER BY o.order_date DESC NULLS LAST,d.delivery_id DESC LIMIT 500
 ) x;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_delivery_detail(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); v jsonb;
BEGIN
 SELECT jsonb_build_object('delivery_id',d.delivery_id,'order_id',d.order_id,'employee_id',d.employee_id,
  'status',d.status,'pickup_time',d.pickup_time,'delivery_time',d.delivery_time,'note',d.note,
  'orders',jsonb_build_object('order_date',o.order_date,'total_amount',o.total_amount,'delivery_address',o.delivery_address,
   'users',jsonb_build_object('name',customer.name,'phone',customer.phone)),
  'users',jsonb_build_object('name',shipper.name,'phone',shipper.phone))
 INTO v FROM ${q}.deliveries d JOIN ${q}.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
 LEFT JOIN ${q}.users customer ON customer.user_id=o.user_id
 LEFT JOIN ${q}.users shipper ON shipper.user_id=d.employee_id
 WHERE d.order_id=p_order AND d.store_id=(c->>'store_id')::uuid;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_delivery_shippers() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); v jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',u.user_id,'name',u.name,'phone',u.phone,'role_name',r.role_name,'status',u.status) ORDER BY u.name),'[]'::jsonb)
 INTO v FROM ${q}.users u JOIN ${q}.roles r ON r.role_id=u.role_id
 JOIN ${q}.store_members m ON m.user_id=u.user_id AND m.store_id=(c->>'store_id')::uuid AND m.status='active'
 WHERE u.status='active' AND r.is_shipper IS TRUE;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_orders(p_status text,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); v jsonb;
BEGIN
 IF p_status IS NOT NULL AND p_status NOT IN ('pending','confirmed','preparing','delivering','completed','cancelled') OR p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to THEN
  RAISE EXCEPTION 'Invalid order filters' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(jsonb_agg(x.row_data ORDER BY x.order_date DESC NULLS LAST,x.order_id),'[]'::jsonb) INTO v
 FROM (
  SELECT o.order_date,o.order_id,jsonb_build_object('order_id',o.order_id,'user_id',o.user_id,
   'customer_name',u.name,'customer_phone',u.phone,'order_date',o.order_date,'status',o.status,
   'total_amount',o.total_amount,'delivery_address',o.delivery_address,'delivery_fee',o.delivery_fee,
   'note',o.note,'created_at',o.created_at,'payment_method',p.method,'payment_status',p.status,
   'item_count',coalesce((SELECT sum(oi.quantity) FROM ${q}.order_items oi WHERE oi.order_id=o.order_id),0)) AS row_data
  FROM ${q}.orders o LEFT JOIN ${q}.users u ON u.user_id=o.user_id
  LEFT JOIN LATERAL (SELECT pay.method,pay.status FROM ${q}.payments pay WHERE pay.order_id=o.order_id ORDER BY pay.payment_date DESC NULLS LAST,pay.payment_id DESC LIMIT 1) p ON true
  WHERE o.store_id=(c->>'store_id')::uuid AND (p_status IS NULL OR o.status=p_status)
   AND (p_from IS NULL OR o.order_date>=p_from) AND (p_to IS NULL OR o.order_date<p_to+1)
  ORDER BY o.order_date DESC NULLS LAST,o.order_id LIMIT 500
 ) x;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_order_detail(p_order uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); v jsonb;
BEGIN
 SELECT jsonb_build_object('order_id',o.order_id,'user_id',o.user_id,'customer_name',u.name,'customer_phone',u.phone,
  'order_date',o.order_date,'status',o.status,'total_amount',o.total_amount,'delivery_address',o.delivery_address,
  'delivery_fee',o.delivery_fee,'note',o.note,'created_at',o.created_at,'payment_method',p.method,
  'payment_status',p.status,'item_count',coalesce((SELECT sum(oi.quantity) FROM ${q}.order_items oi WHERE oi.order_id=o.order_id),0),
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('order_item_id',oi.order_item_id,'order_id',oi.order_id,
   'product_id',oi.product_id,'product_name',pr.name,'batch_id',oi.batch_id,'quantity',oi.quantity,'price',oi.price,
   'line_total',oi.price*oi.quantity,'note',oi.note) ORDER BY oi.order_item_id)
   FROM ${q}.order_items oi LEFT JOIN ${q}.products pr ON pr.product_id=oi.product_id AND pr.store_id=o.store_id
   WHERE oi.order_id=o.order_id),'[]'::jsonb))
 INTO v FROM ${q}.orders o LEFT JOIN ${q}.users u ON u.user_id=o.user_id
 LEFT JOIN LATERAL (SELECT pay.method,pay.status FROM ${q}.payments pay WHERE pay.order_id=o.order_id ORDER BY pay.payment_date DESC NULLS LAST,pay.payment_id DESC LIMIT 1) p ON true
 WHERE o.order_id=p_order AND o.store_id=(c->>'store_id')::uuid;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_order_status(p_order uuid,p_status text,p_note text,p_employee uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); o ${q}.orders%ROWTYPE; cancelled jsonb;
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('pending','confirmed','preparing','delivering','completed','cancelled') OR p_note IS NOT NULL AND length(p_note)>500 THEN
  RETURN jsonb_build_object('error','invalid_status');
 END IF;
 PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended(p_order::text,0));
 SELECT * INTO o FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF p_status='cancelled' THEN
  cancelled:=${q}.gp_cancel_reserved_order(p_order,(c->>'store_id')::uuid,NULL,p_note,true);
  IF cancelled ? 'error' THEN RETURN cancelled; END IF;
  RETURN ${q}.gp_canonical_admin_order_detail(p_order);
 END IF;
 IF NOT ((o.status='pending' AND p_status IN ('confirmed','cancelled')) OR
  (o.status='confirmed' AND p_status IN ('preparing','cancelled')) OR
  (o.status='preparing' AND p_status IN ('delivering','cancelled')) OR
  (o.status='delivering' AND p_status IN ('completed','cancelled'))) THEN
  RETURN jsonb_build_object('error','invalid_transition');
 END IF;
 IF p_status='delivering' THEN
  PERFORM ${q}.gp_start_order_delivery((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_order,p_employee,p_note);
 ELSE
  UPDATE ${q}.orders SET status=p_status,note=coalesce(nullif(trim(p_note),''),note),updated_at=now()
   WHERE order_id=o.order_id AND store_id=o.store_id;
 END IF;
 RETURN ${q}.gp_canonical_admin_order_detail(p_order);
END $fn$;
DROP FUNCTION IF EXISTS ${q}.gp_canonical_admin_delivery_assign(uuid,uuid,text);
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_delivery_assign(p_order uuid,p_employee uuid,p_note text,p_expected uuid,p_status text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin');
BEGIN
 PERFORM ${q}.gp_assign_delivery((c->>'user_id')::uuid,(c->>'store_id')::uuid,p_order,p_employee,p_expected,p_status,p_note);
 RETURN ${q}.gp_canonical_admin_delivery_detail(p_order);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_admin_delivery_status(p_order uuid,p_status text,p_employee uuid,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('admin'); d ${q}.deliveries%ROWTYPE;
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('assigned','picked_up','delivering','delivered') OR p_note IS NOT NULL AND length(p_note)>500 THEN
  RAISE EXCEPTION 'Invalid delivery status' USING ERRCODE='22023';
 END IF;
 SELECT x.* INTO d FROM ${q}.deliveries x JOIN ${q}.orders o ON o.order_id=x.order_id AND o.store_id=x.store_id
 WHERE x.order_id=p_order AND x.store_id=(c->>'store_id')::uuid FOR UPDATE OF x;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF NOT ((d.status='assigned' AND p_status IN ('picked_up','delivering')) OR (d.status='picked_up' AND p_status IN ('delivering','delivered')) OR (d.status='delivering' AND p_status='delivered')) THEN
  RETURN jsonb_build_object('error','invalid_transition');
 END IF;
 IF p_employee IS NOT NULL AND p_employee IS DISTINCT FROM d.employee_id THEN
  RETURN jsonb_build_object('error','conflict');
 END IF;
 IF p_status='delivered' AND NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=p_order AND store_id=(c->>'store_id')::uuid AND status='delivering') THEN
  RETURN jsonb_build_object('error','order_not_delivering');
 END IF;
 UPDATE ${q}.deliveries SET status=p_status,
  note=nullif(trim(coalesce(p_note,'')),''),
  pickup_time=CASE WHEN p_status='picked_up' AND pickup_time IS NULL THEN now() ELSE pickup_time END,
  delivery_time=CASE WHEN p_status='delivered' AND delivery_time IS NULL THEN now() ELSE delivery_time END
 WHERE delivery_id=d.delivery_id;
 RETURN ${q}.gp_canonical_admin_delivery_detail(p_order);
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_delivery_status(p_order uuid,p_current text,p_next text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${q}.gp_canonical_actor('shipper'); d ${q}.deliveries%ROWTYPE; v jsonb;
BEGIN
 IF NOT ((p_current='assigned' AND p_next='picked_up') OR (p_current='picked_up' AND p_next='delivering') OR (p_current='delivering' AND p_next='delivered')) THEN
  RETURN jsonb_build_object('error','invalid_transition');
 END IF;
 SELECT x.* INTO d FROM ${q}.deliveries x JOIN ${q}.orders o ON o.order_id=x.order_id AND o.store_id=x.store_id
 WHERE x.order_id=p_order AND x.store_id=(c->>'store_id')::uuid AND x.employee_id=(c->>'user_id')::uuid FOR UPDATE OF x;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF d.status IS DISTINCT FROM p_current THEN RETURN jsonb_build_object('error','conflict'); END IF;
 IF p_next='delivered' AND NOT EXISTS(SELECT 1 FROM ${q}.orders WHERE order_id=d.order_id AND store_id=d.store_id AND status='delivering') THEN
  RETURN jsonb_build_object('error','order_not_delivering');
 END IF;
 UPDATE ${q}.deliveries SET status=p_next,
  pickup_time=CASE WHEN p_next='picked_up' THEN now() ELSE pickup_time END,
  delivery_time=CASE WHEN p_next='delivered' THEN now() ELSE delivery_time END
 WHERE delivery_id=d.delivery_id RETURNING * INTO d;
 SELECT jsonb_build_object('delivery_id',d.delivery_id,'order_id',d.order_id,'employee_id',d.employee_id,'store_id',d.store_id,
  'status',d.status,'pickup_time',d.pickup_time,'delivery_time',d.delivery_time,
  'orders',jsonb_build_object('order_date',o.order_date,'delivery_address',o.delivery_address,
   'delivery_latitude',o.delivery_latitude,'delivery_longitude',o.delivery_longitude,
   'total_amount',o.total_amount,'store_id',o.store_id,'users',jsonb_build_object('name',u.name,'phone',u.phone)))
 INTO v FROM ${q}.orders o LEFT JOIN ${q}.users u ON u.user_id=o.user_id
 WHERE o.order_id=d.order_id AND o.store_id=d.store_id;
 RETURN v;
END $fn$;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_sync_projection(p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb := ${claims};
 r jsonb; u jsonb; s jsonb; m jsonb; mu jsonb; mr jsonb; ur jsonb; memr jsonb;
 v_role_id uuid; v_user_role_id uuid; v_mgr_role_id uuid; v_mem_role_id uuid;
 v_store_exists boolean := false;
BEGIN
 IF c IS NULL OR c->>'schema' IS DISTINCT FROM ${lit(schema)} OR c->>'database_key' IS DISTINCT FROM ${lit(databaseKey)} OR c->>'portal' IS DISTINCT FROM 'control' OR c->>'role' IS DISTINCT FROM '${BUSINESS_ROLE}' OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' OR coalesce(c->>'user_id','') !~ '^[0-9a-f-]{36}$' THEN
  RAISE EXCEPTION 'Invalid control sync scope' USING ERRCODE='42501';
 END IF;
 IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
  RAISE EXCEPTION 'Invalid projection payload' USING ERRCODE='22023';
 END IF;

 IF p_data ? 'role' AND jsonb_typeof(p_data->'role') = 'object' THEN
  r := p_data->'role';
  SELECT role_id INTO v_role_id FROM ${q}.roles WHERE role_id=(r->>'role_id')::uuid;
  IF v_role_id IS NULL AND NULLIF(btrim(coalesce(r->>'role_name','')),'') IS NOT NULL THEN
   SELECT role_id INTO v_role_id FROM ${q}.roles WHERE lower(btrim(role_name))=lower(btrim(r->>'role_name')) LIMIT 1;
  END IF;
  IF v_role_id IS NOT NULL THEN
   UPDATE ${q}.roles SET description=r->>'description',is_customer=coalesce((r->>'is_customer')::boolean,false),is_admin=coalesce((r->>'is_admin')::boolean,false),is_manager=coalesce((r->>'is_manager')::boolean,false),is_employee=coalesce((r->>'is_employee')::boolean,false),is_shipper=coalesce((r->>'is_shipper')::boolean,false) WHERE role_id=v_role_id;
  ELSE
   v_role_id := (r->>'role_id')::uuid;
   INSERT INTO ${q}.roles(role_id,role_name,description,is_customer,is_admin,is_manager,is_employee,is_shipper)
   VALUES (v_role_id,r->>'role_name',r->>'description',coalesce((r->>'is_customer')::boolean,false),coalesce((r->>'is_admin')::boolean,false),coalesce((r->>'is_manager')::boolean,false),coalesce((r->>'is_employee')::boolean,false),coalesce((r->>'is_shipper')::boolean,false));
  END IF;
 END IF;

 IF p_data ? 'manager_role' AND jsonb_typeof(p_data->'manager_role') = 'object' THEN
  mr := p_data->'manager_role';
  SELECT role_id INTO v_mgr_role_id FROM ${q}.roles WHERE role_id=(mr->>'role_id')::uuid;
  IF v_mgr_role_id IS NULL AND NULLIF(btrim(coalesce(mr->>'role_name','')),'') IS NOT NULL THEN
   SELECT role_id INTO v_mgr_role_id FROM ${q}.roles WHERE lower(btrim(role_name))=lower(btrim(mr->>'role_name')) LIMIT 1;
  END IF;
  IF v_mgr_role_id IS NOT NULL THEN
   UPDATE ${q}.roles SET description=mr->>'description',is_customer=coalesce((mr->>'is_customer')::boolean,false),is_admin=coalesce((mr->>'is_admin')::boolean,false),is_manager=coalesce((mr->>'is_manager')::boolean,false),is_employee=coalesce((mr->>'is_employee')::boolean,false),is_shipper=coalesce((mr->>'is_shipper')::boolean,false) WHERE role_id=v_mgr_role_id;
  ELSE
   v_mgr_role_id := (mr->>'role_id')::uuid;
   INSERT INTO ${q}.roles(role_id,role_name,description,is_customer,is_admin,is_manager,is_employee,is_shipper)
   VALUES (v_mgr_role_id,mr->>'role_name',mr->>'description',coalesce((mr->>'is_customer')::boolean,false),coalesce((mr->>'is_admin')::boolean,false),coalesce((mr->>'is_manager')::boolean,false),coalesce((mr->>'is_employee')::boolean,false),coalesce((mr->>'is_shipper')::boolean,false));
  END IF;
 END IF;

 IF p_data ? 'user_role' AND jsonb_typeof(p_data->'user_role') = 'object' THEN
  ur := p_data->'user_role';
  SELECT role_id INTO v_user_role_id FROM ${q}.roles WHERE role_id=(ur->>'role_id')::uuid;
  IF v_user_role_id IS NULL AND NULLIF(btrim(coalesce(ur->>'role_name','')),'') IS NOT NULL THEN
   SELECT role_id INTO v_user_role_id FROM ${q}.roles WHERE lower(btrim(role_name))=lower(btrim(ur->>'role_name')) LIMIT 1;
  END IF;
  IF v_user_role_id IS NOT NULL THEN
   UPDATE ${q}.roles SET description=ur->>'description',is_customer=coalesce((ur->>'is_customer')::boolean,false),is_admin=coalesce((ur->>'is_admin')::boolean,false),is_manager=coalesce((ur->>'is_manager')::boolean,false),is_employee=coalesce((ur->>'is_employee')::boolean,false),is_shipper=coalesce((ur->>'is_shipper')::boolean,false) WHERE role_id=v_user_role_id;
  ELSE
   v_user_role_id := (ur->>'role_id')::uuid;
   INSERT INTO ${q}.roles(role_id,role_name,description,is_customer,is_admin,is_manager,is_employee,is_shipper)
   VALUES (v_user_role_id,ur->>'role_name',ur->>'description',coalesce((ur->>'is_customer')::boolean,false),coalesce((ur->>'is_admin')::boolean,false),coalesce((ur->>'is_manager')::boolean,false),coalesce((ur->>'is_employee')::boolean,false),coalesce((ur->>'is_shipper')::boolean,false));
  END IF;
 END IF;

 IF p_data ? 'member_role' AND jsonb_typeof(p_data->'member_role') = 'object' THEN
  memr := p_data->'member_role';
  SELECT role_id INTO v_mem_role_id FROM ${q}.roles WHERE role_id=(memr->>'role_id')::uuid;
  IF v_mem_role_id IS NULL AND NULLIF(btrim(coalesce(memr->>'role_name','')),'') IS NOT NULL THEN
   SELECT role_id INTO v_mem_role_id FROM ${q}.roles WHERE lower(btrim(role_name))=lower(btrim(memr->>'role_name')) LIMIT 1;
  END IF;
  IF v_mem_role_id IS NOT NULL THEN
   UPDATE ${q}.roles SET description=memr->>'description',is_customer=coalesce((memr->>'is_customer')::boolean,false),is_admin=coalesce((memr->>'is_admin')::boolean,false),is_manager=coalesce((memr->>'is_manager')::boolean,false),is_employee=coalesce((memr->>'is_employee')::boolean,false),is_shipper=coalesce((memr->>'is_shipper')::boolean,false) WHERE role_id=v_mem_role_id;
  ELSE
   v_mem_role_id := (memr->>'role_id')::uuid;
   INSERT INTO ${q}.roles(role_id,role_name,description,is_customer,is_admin,is_manager,is_employee,is_shipper)
   VALUES (v_mem_role_id,memr->>'role_name',memr->>'description',coalesce((memr->>'is_customer')::boolean,false),coalesce((memr->>'is_admin')::boolean,false),coalesce((memr->>'is_manager')::boolean,false),coalesce((memr->>'is_employee')::boolean,false),coalesce((memr->>'is_shipper')::boolean,false));
  END IF;
 END IF;

 IF p_data ? 'manager_user' AND jsonb_typeof(p_data->'manager_user') = 'object' THEN
  mu := p_data->'manager_user';
  v_store_exists := false;
  IF NULLIF(mu->>'store_id','') IS NOT NULL THEN
   SELECT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(mu->>'store_id')::uuid) INTO v_store_exists;
  END IF;
  INSERT INTO ${q}.users(user_id,role_id,store_id,name,email,password,phone,address,latitude,longitude,image_url,status)
  VALUES ((mu->>'user_id')::uuid,coalesce(v_mgr_role_id,v_role_id,NULLIF(mu->>'role_id','')::uuid),CASE WHEN v_store_exists THEN NULLIF(mu->>'store_id','')::uuid ELSE NULL END,mu->>'name',lower(btrim(mu->>'email')),coalesce(NULLIF(mu->>'password',''),'!disabled-projection'),mu->>'phone',mu->>'address',NULLIF(mu->>'latitude','')::numeric(10,7),NULLIF(mu->>'longitude','')::numeric(10,7),mu->>'image_url',coalesce(mu->>'status','active'))
  ON CONFLICT (user_id) DO UPDATE SET role_id=EXCLUDED.role_id,store_id=CASE WHEN v_store_exists THEN EXCLUDED.store_id ELSE ${q}.users.store_id END,name=EXCLUDED.name,email=EXCLUDED.email,password=EXCLUDED.password,phone=EXCLUDED.phone,address=EXCLUDED.address,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,image_url=EXCLUDED.image_url,status=EXCLUDED.status;
 END IF;

 IF p_data ? 'user' AND jsonb_typeof(p_data->'user') = 'object' THEN
  u := p_data->'user';
  v_store_exists := false;
  IF NULLIF(u->>'store_id','') IS NOT NULL THEN
   SELECT EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(u->>'store_id')::uuid) INTO v_store_exists;
  END IF;
  INSERT INTO ${q}.users(user_id,role_id,store_id,name,email,password,phone,address,latitude,longitude,image_url,status)
  VALUES ((u->>'user_id')::uuid,coalesce(v_user_role_id,v_role_id,NULLIF(u->>'role_id','')::uuid),CASE WHEN v_store_exists THEN NULLIF(u->>'store_id','')::uuid ELSE NULL END,u->>'name',lower(btrim(u->>'email')),coalesce(NULLIF(u->>'password',''),'!disabled-projection'),u->>'phone',u->>'address',NULLIF(u->>'latitude','')::numeric(10,7),NULLIF(u->>'longitude','')::numeric(10,7),u->>'image_url',coalesce(u->>'status','active'))
  ON CONFLICT (user_id) DO UPDATE SET role_id=EXCLUDED.role_id,store_id=CASE WHEN v_store_exists THEN EXCLUDED.store_id ELSE ${q}.users.store_id END,name=EXCLUDED.name,email=EXCLUDED.email,password=EXCLUDED.password,phone=EXCLUDED.phone,address=EXCLUDED.address,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,image_url=EXCLUDED.image_url,status=EXCLUDED.status;
 END IF;

 IF p_data ? 'store' AND jsonb_typeof(p_data->'store') = 'object' THEN
  s := p_data->'store';
  INSERT INTO ${q}.stores(store_id,name,description,address,ward,district,city,phone,email,manager_id,status,latitude,longitude,opening_time,closing_time)
  VALUES ((s->>'store_id')::uuid,s->>'name',s->>'description',s->>'address',s->>'ward',s->>'district',s->>'city',s->>'phone',s->>'email',NULLIF(s->>'manager_id','')::uuid,coalesce(s->>'status','active'),NULLIF(s->>'latitude','')::numeric(10,7),NULLIF(s->>'longitude','')::numeric(10,7),NULLIF(s->>'opening_time','')::time,NULLIF(s->>'closing_time','')::time)
  ON CONFLICT (store_id) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,address=EXCLUDED.address,ward=EXCLUDED.ward,district=EXCLUDED.district,city=EXCLUDED.city,phone=EXCLUDED.phone,email=EXCLUDED.email,manager_id=EXCLUDED.manager_id,status=EXCLUDED.status,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,opening_time=EXCLUDED.opening_time,closing_time=EXCLUDED.closing_time;
  INSERT INTO ${q}.store_settings(store_id) VALUES ((s->>'store_id')::uuid) ON CONFLICT (store_id) DO NOTHING;
 END IF;

 IF p_data ? 'manager_user' AND jsonb_typeof(p_data->'manager_user') = 'object' AND NULLIF(mu->>'store_id','') IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(mu->>'store_id')::uuid) THEN
   UPDATE ${q}.users SET store_id=(mu->>'store_id')::uuid WHERE user_id=(mu->>'user_id')::uuid AND store_id IS DISTINCT FROM (mu->>'store_id')::uuid;
  END IF;
 END IF;

 IF p_data ? 'user' AND jsonb_typeof(p_data->'user') = 'object' AND NULLIF(u->>'store_id','') IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(u->>'store_id')::uuid) THEN
   UPDATE ${q}.users SET store_id=(u->>'store_id')::uuid WHERE user_id=(u->>'user_id')::uuid AND store_id IS DISTINCT FROM (u->>'store_id')::uuid;
  END IF;
 END IF;

 IF p_data ? 'member' AND jsonb_typeof(p_data->'member') = 'object' THEN
  m := p_data->'member';
  IF EXISTS(SELECT 1 FROM ${q}.stores WHERE store_id=(m->>'store_id')::uuid) THEN
   INSERT INTO ${q}.store_members(store_id,user_id,role_id,status)
   VALUES ((m->>'store_id')::uuid,(m->>'user_id')::uuid,coalesce(v_mem_role_id,v_user_role_id,v_role_id,(m->>'role_id')::uuid),coalesce(m->>'status','active'))
   ON CONFLICT (store_id,user_id) DO UPDATE SET role_id=EXCLUDED.role_id,status=EXCLUDED.status;
  END IF;
 END IF;

 IF coalesce(p_data->>'delete_member_store','') ~ '^[0-9a-f-]{36}$' AND coalesce(p_data->>'delete_member_user','') ~ '^[0-9a-f-]{36}$' THEN
  DELETE FROM ${q}.store_members WHERE store_id=(p_data->>'delete_member_store')::uuid AND user_id=(p_data->>'delete_member_user')::uuid;
 END IF;
 IF coalesce(p_data->>'delete_user','') ~ '^[0-9a-f-]{36}$' THEN
  BEGIN
   DELETE FROM ${q}.store_members WHERE user_id=(p_data->>'delete_user')::uuid;
   DELETE FROM ${q}.users WHERE user_id=(p_data->>'delete_user')::uuid;
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
 END IF;
 IF coalesce(p_data->>'delete_store','') ~ '^[0-9a-f-]{36}$' THEN
  BEGIN
   DELETE FROM ${q}.store_members WHERE store_id=(p_data->>'delete_store')::uuid;
   DELETE FROM ${q}.stores WHERE store_id=(p_data->>'delete_store')::uuid;
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
 END IF;
 IF coalesce(p_data->>'delete_role','') ~ '^[0-9a-f-]{36}$' THEN
  BEGIN
   DELETE FROM ${q}.roles WHERE role_id=(p_data->>'delete_role')::uuid;
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
 END IF;
 RETURN jsonb_build_object('ok',true);
END $fn$;
${Object.entries(functions).map(([f,args])=>`REVOKE ALL ON FUNCTION ${q}.${f}(${args}) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE};\nGRANT EXECUTE ON FUNCTION ${q}.${f}(${args}) TO ${BUSINESS_ROLE};`).join('\n')}
${Object.entries(readFunctions).map(([f,args])=>`REVOKE ALL ON FUNCTION ${q}.${f}(${args}) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE};\nGRANT EXECUTE ON FUNCTION ${q}.${f}(${args}) TO greenplus_canonical_read;`).join('\n')}`;}
export function businessPayload(op,body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid business payload');
 const allowed={
  'shipping-quote':['addressId','cartItemIds','productId','quantity','itemNote'],
  checkout:['addressId','idempotencyKey','note','expectedTotal'],
  'checkout-selected':['addressId','idempotencyKey','note','cartItemIds','expectedTotal'],
  'buy-now':['addressId','idempotencyKey','note','productId','quantity','itemNote','expectedTotal'],
  'client-cart':['action','productId','quantity','cartItemId','note'],
  'shipper-availability-read':[],'shipper-availability':['available'],'dispatch-publish':['latitude','longitude','accuracy','capturedAt','stop'],'admin-dispatch-candidates':[],'delivery-publish':['orderId','latitude','longitude','accuracy','capturedAt','stop'],
  'delivery-read':['orderId'],'client-payment-history':[],'client-payment-begin':['orderId','provider','requestKey'],'client-order-note':['orderId','note'],'client-order-cancel':['orderId','note'],'client-orders':[],'client-order-detail':['orderId'],'client-complaint-submit':['orderId','type','description'],'client-complaints':[],
  'shipper-deliveries':[],'delivery-status':['orderId','currentStatus','status'],
  'shipper-delivery-detail':['orderId'],'admin-orders':['status','fromDate','toDate'],
  'admin-order-detail':['orderId'],'admin-order-status':['orderId','status','note','employeeId'],
  'admin-delivery-fleet':[],'admin-deliveries':[],'admin-delivery-detail':['orderId'],
  'admin-delivery-shippers':[],'admin-delivery-assign':['orderId','employeeId','note','expectedEmployeeId','status'],
  'admin-delivery-status':['orderId','status','employeeId','note'],
 }[op];
 if(!allowed||Object.keys(body).some(k=>!allowed.includes(k)))throw Error('Unexpected business field');
 if(op==='shipping-quote'){
  if(typeof body.addressId!=='string'||!UUID.test(body.addressId))throw Error('Invalid saved address');
  return {addressId:body.addressId, intent:checkoutIntent(body)};
 }
 if(['checkout','checkout-selected','buy-now'].includes(op)){
  if(!UUID.test(body.addressId??'')||typeof body.idempotencyKey!=='string'||
   !/^[A-Za-z0-9._:-]{8,128}$/.test(body.idempotencyKey)||
   body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid checkout');
  const intent=checkoutIntent(body);
  if(intent.mode!==({'checkout':'cart','checkout-selected':'selected','buy-now':'buy-now'}[op]))throw Error('Invalid checkout intent');
  return {addressId:body.addressId,intent};
 }
 if(op==='client-cart'){
  if(!['read','add','set','remove','note'].includes(body.action)||body.productId!==undefined&&!UUID.test(body.productId)||
   body.cartItemId!==undefined&&!UUID.test(body.cartItemId)||body.quantity!==undefined&&(!Number.isInteger(body.quantity)||body.quantity<1||body.quantity>999)||
   body.note!==undefined&&(typeof body.note!=='string'||body.note.length>255))throw Error('Invalid cart request');
  if(['add','set'].includes(body.action)&&(!UUID.test(body.productId??'')||!Number.isInteger(body.quantity)))throw Error('Invalid cart request');
  if(body.action==='remove'&&!UUID.test(body.productId??''))throw Error('Invalid cart request');
  if(body.action==='note'&&!UUID.test(body.cartItemId??body.productId??''))throw Error('Invalid cart request');
  return {p_action:body.action,p_product:body.productId??null,p_quantity:body.quantity??null,p_item:body.cartItemId??null,p_note:body.note??null};
 }
 if(op==='client-payment-begin'){
  if(!UUID.test(body.orderId??'')||!['momo','vnpay'].includes(body.provider)||typeof body.requestKey!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(body.requestKey))throw Error('Invalid payment request');
  return {p_order:body.orderId,p_provider:body.provider,p_request_key:body.requestKey};
 }
 if(op==='shipper-availability-read'||op==='admin-dispatch-candidates')return {};
 if(op==='dispatch-publish'){
  const stop=body.stop===true;
  if((body.stop!==undefined&&typeof body.stop!=='boolean')||(!stop&&!validDeliveryFix(body)))throw Error('Invalid dispatch fix');
  return {p_lat:stop?null:body.latitude,p_lon:stop?null:body.longitude,p_accuracy:stop?null:body.accuracy,p_captured_at:stop?null:body.capturedAt,p_stop:stop};
 }
 if(op==='shipper-availability'){if(typeof body.available!=='boolean')throw Error('Invalid availability');return {p_available:body.available};}
 if(op==='admin-orders'){
  const statuses=['pending','confirmed','preparing','delivering','completed','cancelled'];
  const validDate=value=>value===undefined||typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);
  if(body.status!==undefined&&!statuses.includes(body.status)||!validDate(body.fromDate)||!validDate(body.toDate)||
   body.fromDate!==undefined&&body.toDate!==undefined&&body.fromDate>body.toDate)throw Error('Invalid order filters');
  return {p_status:body.status??null,p_from:body.fromDate??null,p_to:body.toDate??null};
 }
 if(op==='shipper-deliveries'||op==='admin-deliveries'||op==='admin-delivery-fleet'||op==='admin-delivery-shippers'||op==='client-orders'||op==='client-payment-history')return {};
 if(op==='admin-order-status'){
  if(!['pending','confirmed','preparing','delivering','completed','cancelled'].includes(body.status)||
   body.employeeId!==undefined&&body.employeeId!==null&&!UUID.test(body.employeeId)||
   body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid order status');
  return {p_order:body.orderId,p_status:body.status,p_note:body.note??'',p_employee:body.employeeId??null};
 }
 if(op==='admin-delivery-assign'){
  if(!UUID.test(body.orderId??'')||!UUID.test(body.employeeId??'')||
   body.expectedEmployeeId!=null&&!UUID.test(body.expectedEmployeeId)||
   body.status!=null&&!['assigned','picked_up','delivering','delivered'].includes(body.status)||
   body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid assignment');
  return {p_order:body.orderId,p_employee:body.employeeId,p_note:body.note??null,p_expected:body.expectedEmployeeId??null,p_status:body.status??null};
 }
 if(op==='client-complaints')return {};
 if(op==='client-complaint-submit'){
  if(!UUID.test(body.orderId??'')||!['quality','damaged','missing_items','wrong_item','late_delivery','other'].includes(body.type)||
    typeof body.description!=='string'||body.description.trim().length<10||body.description.trim().length>3000)throw Error('Invalid complaint');
  return {p_order:body.orderId,p_type:body.type,p_description:body.description.trim()};
 }
 if(!UUID.test(body.orderId??''))throw Error('Invalid order');
 if(op==='client-order-note'){
  if(typeof body.note!=='string'||body.note.length>2000)throw Error('Invalid order note');
  return {p_order:body.orderId,p_note:body.note};
 }
 if(op==='client-order-cancel'){
  if(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid cancellation note');
  return {p_order:body.orderId,p_note:body.note??''};
 }
 if(op==='admin-delivery-status'){
  if(!['assigned','picked_up','delivering','delivered'].includes(body.status)||body.employeeId!==undefined&&body.employeeId!==null&&!UUID.test(body.employeeId)||
   body.note!==undefined&&(typeof body.note!=='string'||body.note.length>500))throw Error('Invalid delivery status');
  return {p_order:body.orderId,p_status:body.status,p_employee:body.employeeId??null,p_note:body.note??''};
 }
 if(op==='delivery-status'){
  const next={assigned:'picked_up',picked_up:'delivering',delivering:'delivered'};
  if(typeof body.currentStatus!=='string'||typeof body.status!=='string'||next[body.currentStatus]!==body.status)throw Error('Invalid delivery transition');
  return {p_order:body.orderId,p_current:body.currentStatus,p_next:body.status};
 }
 if(op==='delivery-read'||op==='shipper-delivery-detail'||op==='admin-delivery-detail'||
  op==='admin-order-detail'||op==='client-order-detail')return {p_order:body.orderId};
 if(body.stop===true)return {p_order:body.orderId,p_lat:null,p_lon:null,p_accuracy:null,p_captured_at:null,p_stop:true};
 if(!validDeliveryFix(body))throw Error('Invalid position');
 return {p_order:body.orderId,p_lat:body.latitude,p_lon:body.longitude,p_accuracy:body.accuracy,p_captured_at:body.capturedAt,p_stop:false};
}
