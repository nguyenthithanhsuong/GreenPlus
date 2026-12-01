-- Applies only to the PG16 Docker business databases. Do not run on Supabase.
-- PostgREST sets request.headers for each transaction; the private gateway sets x-gp-tenant.
-- Direct table operations require this verified request context. Existing SECURITY DEFINER
-- commerce RPCs still depend on their explicit store predicates and gateway validation.
BEGIN;
DO $rls$
DECLARE s text; t text; r regclass;
BEGIN
 FOREACH s IN ARRAY ARRAY['public','pro_a','pro_b'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=s) THEN CONTINUE; END IF;
  FOREACH t IN ARRAY ARRAY['demo_products','products','categories','inventory_stock','commerce_orders','commerce_order_items','commerce_deliveries','commerce_events'] LOOP
   r:=to_regclass(format('%I.%I',s,t));
   IF r IS NULL THEN CONTINUE; END IF;
   EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',s,t);
   EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',s,t);
   EXECUTE format('DROP POLICY IF EXISTS gp_gateway_tenant ON %I.%I',s,t);
   -- Restrictive policy makes future permissive policies unable to widen the tenant boundary.
   EXECUTE format('CREATE POLICY gp_gateway_tenant ON %I.%I AS RESTRICTIVE TO web_anon USING (store_id::text = (coalesce(nullif(current_setting(''request.headers'',true),''''),''{}'')::jsonb ->> ''x-gp-tenant'')) WITH CHECK (store_id::text = (coalesce(nullif(current_setting(''request.headers'',true),''''),''{}'')::jsonb ->> ''x-gp-tenant''))',s,t);
   EXECUTE format('DROP POLICY IF EXISTS gp_gateway_allow_scoped ON %I.%I',s,t);
   EXECUTE format('CREATE POLICY gp_gateway_allow_scoped ON %I.%I TO web_anon USING (true) WITH CHECK (true)',s,t);
  END LOOP;
 END LOOP;
END $rls$;
COMMIT;
