-- Disposable LOCAL DB only. All fixtures and injected trigger rolled back.
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
BEGIN;
SET LOCAL search_path = extensions, public, pg_catalog;
SELECT plan(29);
SELECT ok(NOT has_function_privilege('anon','public.checkout_cart_with_coordinates(uuid,uuid,text,text,numeric,text,text,numeric,numeric)','EXECUTE'),'anon denied');
SELECT ok(NOT has_function_privilege('authenticated','public.checkout_cart_with_coordinates(uuid,uuid,text,text,numeric,text,text,numeric,numeric)','EXECUTE'),'authenticated denied direct actor spoofing');
SELECT ok(has_function_privilege('service_role','public.checkout_cart_with_coordinates(uuid,uuid,text,text,numeric,text,text,numeric,numeric)','EXECUTE'),'server allowed');
SELECT throws_ok($$SELECT public.checkout_cart_with_coordinates(NULL,NULL,'test-0001','Test delivery address',0,NULL,'cod',91,106)$$,'22023','invalid delivery coordinates','out-of-bounds rejected');
SELECT throws_ok($$SELECT public.checkout_cart_with_coordinates(NULL,NULL,'test-0001','Test delivery address',0,NULL,'momo',10,106)$$,'22023','payment method not available','online method refused');
-- Dedicated random fixtures (never reuse seed/customer accounts).
CREATE TEMP TABLE gp_test_ids(k text PRIMARY KEY,v uuid NOT NULL DEFAULT gen_random_uuid());
INSERT INTO gp_test_ids(k) VALUES ('manager_role'),('customer_role'),('manager'),('customer'),('store'),('other_store'),('category'),('supplier'),('product'),('batch'),('inventory'),('price'),('cart');
CREATE FUNCTION pg_temp.gp_id(text) RETURNS uuid LANGUAGE sql STABLE AS $$SELECT v FROM pg_temp.gp_test_ids WHERE k=$1$$;
INSERT INTO public.roles(role_id,role_name,is_admin,is_manager,is_employee,is_shipper,is_customer) VALUES
(pg_temp.gp_id('manager_role'),'T'||substr(pg_temp.gp_id('manager_role')::text,1,16),false,true,false,false,false),
(pg_temp.gp_id('customer_role'),'T'||substr(pg_temp.gp_id('customer_role')::text,1,16),false,false,false,false,true);
INSERT INTO public.users(user_id,role_id,name,email,password,status) VALUES
(pg_temp.gp_id('manager'),pg_temp.gp_id('manager_role'),'Test Manager',pg_temp.gp_id('manager')::text||'@test.invalid','not-a-login-password','active'),
(pg_temp.gp_id('customer'),pg_temp.gp_id('customer_role'),'Test Customer',pg_temp.gp_id('customer')::text||'@test.invalid','not-a-login-password','active');
INSERT INTO public.stores(store_id,name,address,manager_id,status) VALUES
(pg_temp.gp_id('store'),'Checkout test','Test address',pg_temp.gp_id('manager'),'active'),
(pg_temp.gp_id('other_store'),'Other test','Test address',pg_temp.gp_id('manager'),'active');
INSERT INTO public.categories(category_id,store_id,name) VALUES(pg_temp.gp_id('category'),pg_temp.gp_id('store'),'Test category');
INSERT INTO public.suppliers(supplier_id,store_id,name,address,status) VALUES(pg_temp.gp_id('supplier'),pg_temp.gp_id('store'),'Test supplier','Test address','approved');
INSERT INTO public.products(product_id,store_id,category_id,name,unit,status) VALUES(pg_temp.gp_id('product'),pg_temp.gp_id('store'),pg_temp.gp_id('category'),'Test product','kg','active');
INSERT INTO public.batches(batch_id,store_id,product_id,supplier_id,harvest_date,expire_date,quantity,status,import_price) VALUES(pg_temp.gp_id('batch'),pg_temp.gp_id('store'),pg_temp.gp_id('product'),pg_temp.gp_id('supplier'),CURRENT_DATE,CURRENT_DATE+10,10,'available',1000);
INSERT INTO public.inventory(inventory_id,store_id,batch_id,quantity_available,quantity_reserved) VALUES(pg_temp.gp_id('inventory'),pg_temp.gp_id('store'),pg_temp.gp_id('batch'),10,0);
INSERT INTO public.prices(price_id,store_id,batch_id,price,date,status) VALUES(pg_temp.gp_id('price'),pg_temp.gp_id('store'),pg_temp.gp_id('batch'),2000,CURRENT_DATE,'active');
INSERT INTO public.carts(cart_id,user_id,store_id) VALUES(pg_temp.gp_id('cart'),pg_temp.gp_id('customer'),pg_temp.gp_id('store'));
INSERT INTO public.cart_items(cart_id,store_id,product_id,quantity) VALUES(pg_temp.gp_id('cart'),pg_temp.gp_id('store'),pg_temp.gp_id('product'),2);
CREATE FUNCTION pg_temp.gp_checkout(lat numeric DEFAULT 10.1234567,lon numeric DEFAULT 106.1234567,store uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.checkout_cart_with_coordinates(pg_temp.gp_id('customer'),coalesce(store,pg_temp.gp_id('store')),'test-checkout-0026','Test delivery address',500,NULL,'cod',lat,lon)
$$;
SELECT throws_ok($$SELECT pg_temp.gp_checkout(10,106,pg_temp.gp_id('other_store'))$$,'22023','cart is empty or not found for this store','cross-store checkout denied');
-- Fail after checkout_cart has reserved inventory, created payment, and removed cart items.
CREATE FUNCTION pg_temp.gp_fail_coordinates() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'test injected coordinate failure'; END$$;
CREATE TRIGGER gp_test_coordinate_failure BEFORE UPDATE OF delivery_latitude ON public.orders FOR EACH ROW WHEN (NEW.user_id = OLD.user_id) EXECUTE FUNCTION pg_temp.gp_fail_coordinates();
SELECT throws_ok($$SELECT pg_temp.gp_checkout()$$,'P0001','test injected coordinate failure','fault injected in final update');
DROP TRIGGER gp_test_coordinate_failure ON public.orders;
SELECT is((SELECT quantity_available FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),10,'inventory available rolled back');
SELECT is((SELECT quantity_reserved FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),0,'inventory reserved rolled back');
SELECT is((SELECT count(*) FROM public.cart_items WHERE cart_id=pg_temp.gp_id('cart')),1::bigint,'cart rolled back');
SELECT is((SELECT count(*) FROM public.orders WHERE user_id=pg_temp.gp_id('customer')),0::bigint,'no partial order');
SELECT is((SELECT count(*) FROM public.payments WHERE store_id=pg_temp.gp_id('store')),0::bigint,'no partial payment');
SELECT is((SELECT count(*) FROM public.checkout_requests WHERE user_id=pg_temp.gp_id('customer')),0::bigint,'idempotency rolled back');
SELECT lives_ok($$SELECT pg_temp.gp_checkout()$$,'retry succeeds after injected failure');
SELECT is((SELECT delivery_latitude FROM public.orders WHERE user_id=pg_temp.gp_id('customer')),10.1234567::numeric,'coordinates committed');
SELECT is((pg_temp.gp_checkout()->>'order_id')::uuid,(SELECT order_id FROM public.orders WHERE user_id=pg_temp.gp_id('customer')),'same idempotency key returns same order');
SELECT throws_ok($$SELECT pg_temp.gp_checkout(11,106)$$,'22023','checkout coordinates conflict or order not found','different coordinates denied');
-- Atomic cancellation: scope, stock, payment, retries, and conflict checks.
SELECT ok(NOT has_function_privilege('anon','public.gp_cancel_reserved_order(uuid,uuid,uuid,text,boolean)','EXECUTE'),'anonymous cannot cancel');
SELECT ok(NOT has_function_privilege('authenticated','public.gp_cancel_reserved_order(uuid,uuid,uuid,text,boolean)','EXECUTE'),'authenticated cannot spoof actor');
CREATE FUNCTION pg_temp.gp_cancel(store uuid DEFAULT NULL,customer uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.gp_cancel_reserved_order((SELECT order_id FROM public.orders WHERE user_id=pg_temp.gp_id('customer')),coalesce(store,pg_temp.gp_id('store')),coalesce(customer,pg_temp.gp_id('customer')),'test',false)
$$;
SELECT is(pg_temp.gp_cancel(pg_temp.gp_id('other_store'))->>'error','not_found','wrong tenant cannot cancel');
SELECT is(pg_temp.gp_cancel(NULL,pg_temp.gp_id('manager'))->>'error','not_found','wrong owner cannot cancel');
UPDATE public.payments SET status='paid' WHERE store_id=pg_temp.gp_id('store');
SELECT is(pg_temp.gp_cancel()->>'error','conflict','settled payment is not cancelled');
UPDATE public.payments SET status='pending' WHERE store_id=pg_temp.gp_id('store');
SELECT is((SELECT quantity_reserved FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),2,'reservation remains before authorized cancel');
SELECT is(pg_temp.gp_cancel()->>'status','cancelled','customer cancels own unpaid order');
SELECT is((SELECT status::text FROM public.payments WHERE store_id=pg_temp.gp_id('store')),'cancelled','payment cancelled atomically');
SELECT is((SELECT quantity_available FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),10,'available stock restored');
SELECT is((SELECT quantity_reserved FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),0,'reservation released');
SELECT is(pg_temp.gp_cancel()->>'status','cancelled','retry returns existing cancellation');
SELECT is((SELECT quantity_available FROM public.inventory WHERE inventory_id=pg_temp.gp_id('inventory')),10,'retry never double-restocks');
SELECT * FROM finish();
ROLLBACK;
