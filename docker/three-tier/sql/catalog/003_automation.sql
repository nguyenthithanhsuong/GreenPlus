-- Additive catalog-only migration. Existing fixed slots and tenant data are preserved.
BEGIN;
ALTER TABLE public.tenant_registry DROP CONSTRAINT IF EXISTS valid_slot;
ALTER TABLE public.tenant_registry ADD CONSTRAINT valid_slot CHECK (
 (tier='regular' AND slot='shared') OR
 (tier='pro' AND (slot IN ('pro_a','pro_b') OR slot='pro_'||replace(store_id::text,'-',''))) OR
 (tier='enterprise' AND (slot IN ('enterprise_a','enterprise_b') OR slot='enterprise_'||replace(store_id::text,'-',''))));
ALTER TABLE public.storage_scope_versions DROP CONSTRAINT IF EXISTS storage_scope_versions_check;
ALTER TABLE public.storage_scope_versions DROP CONSTRAINT IF EXISTS scope_destination_valid;
ALTER TABLE public.storage_scope_versions ADD CONSTRAINT scope_destination_valid CHECK (
 (database_key='shared' AND (schema_name IN ('public','pro_a','pro_b') OR schema_name ~ '^pro_[0-9a-f]{32}$')) OR
 ((database_key IN ('enterprise_a','enterprise_b') OR database_key ~ '^enterprise_[0-9a-f]{32}$') AND schema_name='public'));
CREATE TABLE IF NOT EXISTS public.catalog_worker (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), worker_id uuid, heartbeat timestamptz,
 services jsonb NOT NULL DEFAULT '[]'::jsonb
);
INSERT INTO public.catalog_worker(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.catalog_service_commands (
 command_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_key text NOT NULL,
 action text NOT NULL CHECK(action IN ('start','stop')),
 status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','RUNNING','DONE','FAILED')),
 requested_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_one_pending_service_command ON public.catalog_service_commands(service_key) WHERE status IN ('QUEUED','RUNNING');
REVOKE ALL ON public.catalog_worker,public.catalog_service_commands FROM PUBLIC,web_anon;
GRANT SELECT ON public.catalog_worker,public.catalog_service_commands TO web_anon;
CREATE OR REPLACE FUNCTION public.catalog_reserve(p_store uuid,p_name text,p_tier text) RETURNS public.tenant_registry
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE chosen text; result public.tenant_registry;
BEGIN
 PERFORM pg_advisory_xact_lock(86004100);
 IF p_tier='regular' THEN chosen:='shared';
 ELSIF p_tier IN ('pro','enterprise') THEN
  IF NOT EXISTS(SELECT 1 FROM public.catalog_worker WHERE worker_id IS NOT NULL AND heartbeat>now()-interval '90 seconds') THEN RAISE EXCEPTION 'Provisioning worker unavailable'; END IF;
  IF (SELECT count(*) FROM public.tenant_registry WHERE slot ~ '^(pro|enterprise)_[0-9a-f]{32}$')>=20 THEN RAISE EXCEPTION 'Demo resource quota reached'; END IF;
  chosen:=p_tier||'_'||replace(p_store::text,'-','');
 ELSE RAISE EXCEPTION 'Invalid tier'; END IF;
 INSERT INTO public.tenant_registry(store_id,name,tier,slot) VALUES(p_store,p_name,p_tier,chosen) RETURNING * INTO result;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.catalog_request_service(p_service text,p_action text) RETURNS public.catalog_service_commands
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result public.catalog_service_commands;
BEGIN
 IF p_service NOT IN ('db-admin','storage') OR p_action NOT IN ('start','stop') THEN RAISE EXCEPTION 'Invalid service action'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.catalog_worker WHERE worker_id IS NOT NULL AND heartbeat>now()-interval '90 seconds') THEN RAISE EXCEPTION 'Worker unavailable'; END IF;
 INSERT INTO public.catalog_service_commands(service_key,action) VALUES(p_service,p_action) RETURNING * INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.catalog_request_service(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalog_request_service(text,text) TO web_anon;
COMMIT;
