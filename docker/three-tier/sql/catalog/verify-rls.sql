-- Read-only in effect: all changes are rolled back. Execute only on shared demo DB.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE web_anon;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.demo_products) THEN RAISE EXCEPTION 'No context leaked rows'; END IF;
END $$;
SELECT set_config('request.headers','{"x-gp-tenant":"00000000-0000-4000-8000-000000000001"}',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.demo_products WHERE store_id <> '00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'Cross tenant rows'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.demo_products WHERE store_id='00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'Seed Regular A absent; test cannot prove positive isolation'; END IF;
 BEGIN
  INSERT INTO public.demo_products(product_id,store_id,name,price) VALUES(gen_random_uuid(),'00000000-0000-4000-8000-000000000002','negative-test',1);
  RAISE EXCEPTION 'Cross-tenant INSERT unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SELECT set_config('request.headers','{"x-gp-tenant":"00000000-0000-4000-8000-000000000002"}',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.demo_products WHERE store_id <> '00000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Context leaked between tenants'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.demo_products WHERE store_id='00000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'Seed Regular B absent'; END IF;
END $$;
ROLLBACK;
\echo 'PASS: role web_anon, missing context, A/B context, forbidden insert, rolled back.'
