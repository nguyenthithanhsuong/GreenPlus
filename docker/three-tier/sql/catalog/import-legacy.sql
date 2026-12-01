\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(86004100);
CREATE TEMP TABLE legacy_import(store_id uuid,name text,tier text,slot text,created_at timestamptz) ON COMMIT DROP;
\copy legacy_import FROM '/tmp/greenplus-legacy-catalog.csv' WITH (FORMAT csv)
-- First bootstrap only; subsequent starts never overwrite lifecycle state or routing.
INSERT INTO public.tenant_registry(store_id,name,tier,slot,created_at,status)
SELECT store_id,name,tier,slot,created_at,'ACTIVE' FROM legacy_import
WHERE NOT EXISTS (SELECT 1 FROM public.catalog_bootstrap WHERE version=1);
INSERT INTO public.catalog_bootstrap(version) VALUES(1) ON CONFLICT DO NOTHING;
COMMIT;
