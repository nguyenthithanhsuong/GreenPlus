-- Manual staging review. One provider-neutral transaction for routed quotes and checkout.
-- Existing checkout RPCs and historical checkout records remain unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION public.gp_routed_shipping_fee(p_config jsonb,p_meters numeric,p_subtotal numeric)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE
  cfg jsonb := coalesce(p_config,'{}'::jsonb);
  k text; val numeric; base numeric; rate numeric; minimum numeric; free_from numeric; radius numeric;
  km numeric; previous numeric:=0; edge numeric; end_km numeric; variable_fee numeric:=0; band jsonb;
BEGIN
  IF jsonb_typeof(cfg)<>'object' OR p_meters IS NULL OR NOT (p_meters BETWEEN 0 AND 100000)
    OR p_subtotal IS NULL OR NOT (p_subtotal BETWEEN 0 AND 99999999.99) THEN
    RAISE EXCEPTION 'Invalid routed shipping inputs' USING ERRCODE='22023';
  END IF;
  FOREACH k IN ARRAY ARRAY['base_fee','per_km','min_fee','free_from','max_radius_km','distance_factor'] LOOP
    IF cfg ? k THEN
      IF jsonb_typeof(cfg->k)<>'number' THEN RAISE EXCEPTION 'Invalid shipping config' USING ERRCODE='22023'; END IF;
      val:=(cfg->>k)::numeric;
      IF (k='max_radius_km' AND NOT(val BETWEEN 1 AND 100))
        OR (k='distance_factor' AND NOT(val BETWEEN 1 AND 3))
        OR (k NOT IN ('max_radius_km','distance_factor') AND (NOT(val BETWEEN 0 AND 10000000) OR val<>trunc(val))) THEN
        RAISE EXCEPTION 'Invalid shipping config' USING ERRCODE='22023';
      END IF;
    END IF;
  END LOOP;
  base:=coalesce((cfg->>'base_fee')::numeric,15000);
  rate:=coalesce((cfg->>'per_km')::numeric,3000);
  minimum:=coalesce((cfg->>'min_fee')::numeric,15000);
  free_from:=coalesce((cfg->>'free_from')::numeric,0);
  radius:=coalesce((cfg->>'max_radius_km')::numeric,25);
  km:=p_meters/1000;
  IF km>radius THEN RAISE EXCEPTION 'Address outside delivery radius' USING ERRCODE='22023'; END IF;
  IF cfg ? 'distance_bands' THEN
    IF jsonb_typeof(cfg->'distance_bands')<>'array' THEN RAISE EXCEPTION 'Invalid shipping bands' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(cfg->'distance_bands')>12 THEN RAISE EXCEPTION 'Invalid shipping bands' USING ERRCODE='22023'; END IF;
    FOR band IN SELECT value FROM jsonb_array_elements(cfg->'distance_bands') LOOP
      IF jsonb_typeof(band)<>'object' OR jsonb_typeof(band->'up_to_km') IS DISTINCT FROM 'number'
        OR jsonb_typeof(band->'per_km') IS DISTINCT FROM 'number' OR (band-'up_to_km'-'per_km')<>'{}'::jsonb THEN
        RAISE EXCEPTION 'Invalid shipping band' USING ERRCODE='22023';
      END IF;
      edge:=(band->>'up_to_km')::numeric; val:=(band->>'per_km')::numeric;
      IF NOT(edge>previous AND edge<=radius AND val BETWEEN 0 AND 10000000 AND val=trunc(val)) THEN
        RAISE EXCEPTION 'Invalid shipping band' USING ERRCODE='22023';
      END IF;
      end_km:=least(km,edge);
      variable_fee:=variable_fee+greatest(0,end_km-previous)*val;
      previous:=edge;
    END LOOP;
  END IF;
  variable_fee:=variable_fee+greatest(0,km-previous)*rate;
  IF free_from>0 AND p_subtotal>=free_from THEN RETURN 0; END IF;
  RETURN greatest(minimum,base+ceil(variable_fee/1000)*1000);
END $fn$;
REVOKE ALL ON FUNCTION public.gp_routed_shipping_fee(jsonb,numeric,numeric) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.gp_checkout_routed(p_user uuid,p_store uuid,p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
  mode text:=p_request->>'mode'; preview boolean:=coalesce((p_request->>'preview')::boolean,false);
  idem text:=p_request->>'idempotency_key'; address text:=btrim(p_request->>'address');
  dest_lat numeric(10,7):=(p_request->>'latitude')::numeric;
  dest_lon numeric(10,7):=(p_request->>'longitude')::numeric;
  note text:=nullif(btrim(coalesce(p_request->>'note','')),'');
  item_note text:=nullif(btrim(coalesce(p_request->>'item_note','')),'');
  product uuid:=(p_request->>'product')::uuid; qty integer:=(p_request->>'quantity')::integer;
  expected numeric:=(p_request->>'expected_total')::numeric;
  route jsonb:=p_request->'route'; ids uuid[]; planned_ids uuid[]; request_hash text; legacy_key text;
  store_lat numeric; store_lon numeric; config jsonb; meters numeric; fee numeric; subtotal numeric:=0;
  cart uuid; existing record; item record; stock record; allocation record;
  order_id_value uuid; count_items integer; remaining integer; taken integer; changed integer; used bigint;
  items jsonb; allocations jsonb:='[]'::jsonb;
BEGIN
  IF p_user IS NULL OR p_store IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR mode IS NULL OR mode NOT IN ('cart','selected','buy-now')
    OR address IS NULL OR length(address) NOT BETWEEN 5 AND 255 OR length(coalesce(note,''))>500
    OR dest_lat IS NULL OR dest_lon IS NULL OR NOT(dest_lat BETWEEN -90 AND 90 AND dest_lon BETWEEN -180 AND 180)
    OR (NOT preview AND (idem IS NULL OR idem !~ '^[A-Za-z0-9._:-]{8,128}$'))
    OR (expected IS NOT NULL AND NOT(expected BETWEEN 0 AND 99999999.99)) THEN
    RAISE EXCEPTION 'Invalid checkout request' USING ERRCODE='22023';
  END IF;
  IF mode='selected' THEN
    IF jsonb_typeof(p_request->'item_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid selection' USING ERRCODE='22023'; END IF;
    SELECT array_agg(value::uuid ORDER BY value::uuid) INTO ids FROM jsonb_array_elements_text(p_request->'item_ids');
    IF ids IS NULL OR cardinality(ids)>100 OR array_position(ids,NULL) IS NOT NULL
       OR cardinality(ids)<>(SELECT count(DISTINCT id) FROM unnest(ids) id) THEN
      RAISE EXCEPTION 'Invalid selection' USING ERRCODE='22023';
    END IF;
  ELSIF mode='buy-now' THEN
    IF product IS NULL OR qty IS NULL OR qty NOT BETWEEN 1 AND 999 OR length(coalesce(item_note,''))>250 THEN
      RAISE EXCEPTION 'Invalid buy-now request' USING ERRCODE='22023';
    END IF;
  END IF;
  -- All inputs originated from an authenticated server, not browser fee/distance.
  PERFORM 1 FROM public.users u JOIN public.roles r ON r.role_id=u.role_id
    WHERE u.user_id=p_user AND u.status='active' AND r.is_customer FOR SHARE OF u,r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer not active' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text||':'||p_store::text,0));
  request_hash:='routed-v1:'||md5(jsonb_build_object('mode',mode,'address',address,'latitude',dest_lat,
    'longitude',dest_lon,'note',note,'item_ids',ids,'product',product,'quantity',qty,'item_note',item_note,'method','cod')::text);
  IF NOT preview THEN
    SELECT cr.request_hash,cr.order_id,o.total_amount,o.delivery_fee,o.status INTO existing
      FROM public.checkout_requests cr LEFT JOIN public.orders o ON o.order_id=cr.order_id AND o.store_id=p_store AND o.user_id=p_user
      WHERE cr.user_id=p_user AND cr.store_id=p_store AND cr.idempotency_key=idem FOR UPDATE OF cr;
    IF FOUND THEN
      IF existing.request_hash IS DISTINCT FROM request_hash OR existing.order_id IS NULL OR existing.total_amount IS NULL THEN
        RAISE EXCEPTION 'Checkout key conflict' USING ERRCODE='40001';
      END IF;
      RETURN jsonb_build_object('order_id',existing.order_id,'status',existing.status,'total_amount',existing.total_amount,'delivery_fee',existing.delivery_fee,'replayed',true);
    END IF;
    -- Old canonical selected/buy-now wrappers derived keys. Never accidentally
    -- duplicate a previously committed legacy order during the upgrade.
    IF mode='selected' THEN
      legacy_key:=md5(idem||':selected:'||(SELECT string_agg(id::text,',' ORDER BY id) FROM unnest(ids) id));
    ELSIF mode='buy-now' THEN
      legacy_key:=md5(idem||':buy-now:'||product::text||':'||qty::text||':'||coalesce(item_note,''));
    END IF;
    IF legacy_key IS NOT NULL AND EXISTS(SELECT 1 FROM public.checkout_requests WHERE user_id=p_user AND store_id=p_store AND idempotency_key=legacy_key) THEN
      RAISE EXCEPTION 'Legacy checkout already exists; inspect order history' USING ERRCODE='40001';
    END IF;
    -- Cheap first call checks committed requests even if router is offline.
    IF route IS NULL OR route='null'::jsonb THEN RETURN jsonb_build_object('route_required',true); END IF;
  END IF;
  IF jsonb_typeof(route) IS DISTINCT FROM 'object' OR jsonb_typeof(route->'meters') IS DISTINCT FROM 'number'
     OR jsonb_typeof(route->'origin_latitude') IS DISTINCT FROM 'number'
     OR jsonb_typeof(route->'origin_longitude') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Route required' USING ERRCODE='22023';
  END IF;
  meters:=(route->>'meters')::numeric;
  SELECT latitude,longitude INTO store_lat,store_lon FROM public.stores WHERE store_id=p_store AND status='active' FOR SHARE;
  IF NOT FOUND OR store_lat IS NULL OR store_lon IS NULL
    OR store_lat IS DISTINCT FROM (route->>'origin_latitude')::numeric
    OR store_lon IS DISTINCT FROM (route->>'origin_longitude')::numeric THEN
    RAISE EXCEPTION 'Store location changed or unavailable' USING ERRCODE='40001';
  END IF;
  SELECT shipping_config INTO config FROM public.store_settings WHERE store_id=p_store FOR SHARE;
  -- Validate distance/config before locking/reserving stock.
  PERFORM public.gp_routed_shipping_fee(config,meters,0);
  IF mode='buy-now' THEN
    items:=jsonb_build_array(jsonb_build_object('product_id',product,'quantity',qty,'note',item_note));
  ELSE
    SELECT c.cart_id INTO cart FROM public.carts c WHERE c.user_id=p_user AND c.store_id=p_store
      AND EXISTS(SELECT 1 FROM public.cart_items ci WHERE ci.cart_id=c.cart_id AND ci.store_id=p_store)
      ORDER BY c.updated_at DESC NULLS LAST,c.created_at DESC,c.cart_id LIMIT 1 FOR UPDATE OF c;
    IF cart IS NULL THEN RAISE EXCEPTION 'Cart empty' USING ERRCODE='P0002'; END IF;
    IF EXISTS(SELECT 1 FROM public.cart_items WHERE cart_id=cart AND store_id IS DISTINCT FROM p_store) THEN
      RAISE EXCEPTION 'Foreign cart item' USING ERRCODE='42501';
    END IF;
    PERFORM 1 FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.store_id=p_store
      AND (mode='cart' OR ci.cart_item_id=ANY(ids)) ORDER BY ci.product_id,ci.cart_item_id FOR UPDATE;
    SELECT count(*),array_agg(ci.cart_item_id ORDER BY ci.cart_item_id),jsonb_agg(jsonb_build_object('product_id',ci.product_id,'quantity',ci.quantity,'note',ci.note)
      ORDER BY ci.product_id,ci.cart_item_id) INTO count_items,planned_ids,items FROM public.cart_items ci
      WHERE ci.cart_id=cart AND ci.store_id=p_store AND (mode='cart' OR ci.cart_item_id=ANY(ids));
    IF count_items<1 OR count_items>100 OR (mode='selected' AND count_items<>cardinality(ids)) THEN
      RAISE EXCEPTION 'Invalid or missing cart items' USING ERRCODE='P0002';
    END IF;
  END IF;
  -- Same FEFO allocation for preview and commit, including multiple batches
  -- and duplicate product rows. No temporary carts or stock mutation in preview.
  FOR item IN SELECT * FROM jsonb_to_recordset(items) AS x(product_id uuid,quantity integer,note text) ORDER BY product_id LOOP
    IF item.quantity IS NULL OR item.quantity NOT BETWEEN 1 AND 999 THEN RAISE EXCEPTION 'Invalid quantity' USING ERRCODE='22023'; END IF;
    PERFORM 1 FROM public.products WHERE product_id=item.product_id AND store_id=p_store AND status='active' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product unavailable' USING ERRCODE='P0002'; END IF;
    remaining:=item.quantity;
    FOR stock IN
      SELECT i.inventory_id,b.batch_id,i.quantity_available,pr.price
      FROM public.batches b JOIN public.inventory i ON i.batch_id=b.batch_id AND i.store_id=p_store
      JOIN LATERAL (
        SELECT round(price.price*(1-coalesce((
          SELECT max(prm.discount_value) FROM public.promotions prm WHERE prm.store_id=p_store AND prm.product_id=item.product_id
            AND prm.discount_type='percentage' AND prm.status='active' AND prm.start_at<=now() AND prm.end_at>now()
            AND (prm.scope='product' OR (prm.scope='batch' AND prm.batch_id=b.batch_id))
        ),0)/100),2) AS price FROM public.prices price WHERE price.batch_id=b.batch_id AND price.store_id=p_store
          AND coalesce(price.status,'active')='active' AND price.date<=CURRENT_DATE ORDER BY price.date DESC,price.price_id DESC LIMIT 1
      ) pr ON true
      WHERE b.product_id=item.product_id AND b.store_id=p_store AND b.status='available' AND b.expire_date>=CURRENT_DATE AND i.quantity_available>0
      ORDER BY b.expire_date,b.batch_id,i.inventory_id FOR UPDATE OF i FOR SHARE OF b
    LOOP
      IF stock.price IS NULL OR NOT(stock.price BETWEEN 0.01 AND 99999999.99) THEN RAISE EXCEPTION 'Invalid price' USING ERRCODE='22023'; END IF;
      IF (SELECT count(*) FROM public.inventory WHERE batch_id=stock.batch_id AND store_id=p_store)<>1 THEN
        RAISE EXCEPTION 'Ambiguous inventory' USING ERRCODE='40001';
      END IF;
      SELECT coalesce(sum(x.quantity),0) INTO used FROM jsonb_to_recordset(allocations) AS x(inventory_id uuid,quantity integer) WHERE x.inventory_id=stock.inventory_id;
      taken:=least(remaining,greatest(0,stock.quantity_available-used));
      IF taken>0 THEN
        allocations:=allocations||jsonb_build_array(jsonb_build_object('inventory_id',stock.inventory_id,'batch_id',stock.batch_id,
          'product_id',item.product_id,'quantity',taken,'price',stock.price,'note',item.note));
        subtotal:=subtotal+taken*stock.price;
        remaining:=remaining-taken;
      END IF;
      EXIT WHEN remaining=0;
    END LOOP;
    IF remaining>0 THEN RAISE EXCEPTION 'Insufficient stock or price' USING ERRCODE='P0001'; END IF;
    IF jsonb_array_length(allocations)>1000 THEN RAISE EXCEPTION 'Too many allocations' USING ERRCODE='22023'; END IF;
  END LOOP;
  fee:=public.gp_routed_shipping_fee(config,meters,subtotal);
  IF subtotal+fee>99999999.99 THEN RAISE EXCEPTION 'Total exceeds supported amount' USING ERRCODE='22023'; END IF;
  IF preview THEN RETURN jsonb_build_object('fee',fee,'subtotal',subtotal,'total',subtotal+fee,'distanceKm',meters/1000,'distanceKind','road_route','currency','VND'); END IF;
  IF expected IS NOT NULL AND expected<>subtotal+fee THEN RAISE EXCEPTION 'Checkout total changed; refresh quote' USING ERRCODE='40001'; END IF;
  INSERT INTO public.orders(user_id,store_id,total_amount,delivery_address,delivery_fee,note,status,delivery_latitude,delivery_longitude)
    VALUES(p_user,p_store,subtotal+fee,address,fee,note,'pending',dest_lat,dest_lon) RETURNING order_id INTO order_id_value;
  FOR allocation IN SELECT * FROM jsonb_to_recordset(allocations) AS x(inventory_id uuid,batch_id uuid,product_id uuid,quantity integer,price numeric,note text) LOOP
    UPDATE public.inventory SET quantity_available=quantity_available-allocation.quantity,quantity_reserved=coalesce(quantity_reserved,0)+allocation.quantity,last_updated=now()
      WHERE inventory_id=allocation.inventory_id AND store_id=p_store AND quantity_available>=allocation.quantity;
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>1 THEN RAISE EXCEPTION 'Concurrent stock change' USING ERRCODE='40001'; END IF;
    INSERT INTO public.order_items(order_id,store_id,product_id,batch_id,quantity,price,note)
      VALUES(order_id_value,p_store,allocation.product_id,allocation.batch_id,allocation.quantity,allocation.price,allocation.note);
  END LOOP;
  INSERT INTO public.payments(order_id,store_id,method,status,amount) VALUES(order_id_value,p_store,'cod','pending',subtotal+fee);
  INSERT INTO public.checkout_requests(user_id,store_id,idempotency_key,request_hash,order_id) VALUES(p_user,p_store,idem,request_hash,order_id_value);
  IF mode<>'buy-now' THEN
    -- Delete the exact locked snapshot, never items added after planning.
    DELETE FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.store_id=p_store AND ci.cart_item_id=ANY(planned_ids);
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>count_items THEN RAISE EXCEPTION 'Concurrent cart change' USING ERRCODE='40001'; END IF;
  END IF;
  RETURN jsonb_build_object('order_id',order_id_value,'status','pending','total_amount',subtotal+fee,'delivery_fee',fee,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION public.gp_checkout_routed(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_checkout_routed(uuid,uuid,jsonb) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
