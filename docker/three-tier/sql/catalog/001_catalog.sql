-- Independent Docker control plane. No Supabase data, no business rows.
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='web_anon') THEN CREATE ROLE web_anon NOLOGIN; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.tenant_registry (
 store_id uuid PRIMARY KEY,
 name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
 tier text NOT NULL CHECK (tier IN ('regular','pro','enterprise')),
 slot text NOT NULL,
 storage_model text GENERATED ALWAYS AS (CASE tier WHEN 'regular' THEN 'SHARED_SCHEMA' WHEN 'pro' THEN 'SEPARATE_SCHEMA' ELSE 'DEDICATED_DB' END) STORED,
 database_key text GENERATED ALWAYS AS (CASE WHEN tier='enterprise' THEN slot ELSE 'shared' END) STORED,
 schema_name text GENERATED ALWAYS AS (CASE WHEN tier='pro' THEN slot ELSE 'public' END) STORED,
 status text NOT NULL DEFAULT 'PROVISIONING' CHECK (status IN ('PROVISIONING','ACTIVE','SUSPENDED','FAILED','OFFBOARDED')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT valid_slot CHECK ((tier='regular' AND slot='shared') OR (tier='pro' AND slot IN ('pro_a','pro_b')) OR (tier='enterprise' AND slot IN ('enterprise_a','enterprise_b')))
);
-- Never recycle an exclusive slot merely because a tenant is suspended/offboarded/failed.
CREATE UNIQUE INDEX IF NOT EXISTS exclusive_tenant_slot ON public.tenant_registry(slot) WHERE tier <> 'regular';
CREATE TABLE IF NOT EXISTS public.catalog_events (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 store_id uuid NOT NULL REFERENCES public.tenant_registry(store_id),
 previous_status text, new_status text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.storage_scope_versions (
 database_key text NOT NULL,
 schema_name text NOT NULL,
 verified_version text NOT NULL,
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(database_key,schema_name),
 CHECK ((database_key='shared' AND schema_name IN ('public','pro_a','pro_b')) OR (database_key IN ('enterprise_a','enterprise_b') AND schema_name='public'))
);
CREATE TABLE IF NOT EXISTS public.catalog_bootstrap (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION public.catalog_audit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='INSERT' THEN INSERT INTO public.catalog_events(store_id,new_status) VALUES(NEW.store_id,NEW.status);
 ELSIF OLD.status IS DISTINCT FROM NEW.status THEN INSERT INTO public.catalog_events(store_id,previous_status,new_status) VALUES(NEW.store_id,OLD.status,NEW.status); END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalog_status_audit ON public.tenant_registry;
CREATE TRIGGER catalog_status_audit AFTER INSERT OR UPDATE OF status ON public.tenant_registry FOR EACH ROW EXECUTE FUNCTION public.catalog_audit();
CREATE OR REPLACE FUNCTION public.catalog_reserve(p_store uuid,p_name text,p_tier text) RETURNS public.tenant_registry
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE chosen text; result public.tenant_registry;
BEGIN
 PERFORM pg_advisory_xact_lock(86004100);
 IF p_tier='regular' THEN chosen:='shared';
 ELSIF p_tier IN ('pro','enterprise') THEN
  SELECT candidate INTO chosen FROM unnest(CASE WHEN p_tier='pro' THEN ARRAY['pro_a','pro_b'] ELSE ARRAY['enterprise_a','enterprise_b'] END) WITH ORDINALITY AS candidates(candidate,ord)
  WHERE NOT EXISTS (SELECT 1 FROM public.tenant_registry r WHERE r.slot=candidate) ORDER BY ord LIMIT 1;
 ELSE RAISE EXCEPTION 'Invalid tier'; END IF;
 IF chosen IS NULL THEN RAISE EXCEPTION 'No pre-provisioned demo slot available'; END IF;
 INSERT INTO public.tenant_registry(store_id,name,tier,slot) VALUES(p_store,p_name,p_tier,chosen) RETURNING * INTO result;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.catalog_transition(p_store uuid,p_expected text,p_next text) RETURNS public.tenant_registry
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result public.tenant_registry;
BEGIN
 IF NOT coalesce((p_expected='PROVISIONING' AND p_next IN ('ACTIVE','FAILED')) OR (p_expected='ACTIVE' AND p_next='SUSPENDED') OR (p_expected='SUSPENDED' AND p_next IN ('ACTIVE','OFFBOARDED')),false) THEN RAISE EXCEPTION 'Invalid state transition'; END IF;
 UPDATE public.tenant_registry SET status=p_next,updated_at=now() WHERE store_id=p_store AND status=p_expected RETURNING * INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'State conflict'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON public.tenant_registry,public.catalog_events,public.catalog_bootstrap,public.storage_scope_versions FROM PUBLIC,web_anon;
GRANT SELECT ON public.tenant_registry,public.catalog_events,public.catalog_bootstrap,public.storage_scope_versions TO web_anon;
GRANT USAGE ON SCHEMA public TO web_anon;
REVOKE ALL ON FUNCTION public.catalog_reserve(uuid,text,text),public.catalog_transition(uuid,text,text),public.catalog_audit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalog_reserve(uuid,text,text),public.catalog_transition(uuid,text,text) TO web_anon;
COMMIT;
