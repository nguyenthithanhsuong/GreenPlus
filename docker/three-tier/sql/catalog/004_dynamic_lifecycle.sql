BEGIN;
-- Resume dynamic tenants only after the host worker verifies the resources again.
CREATE OR REPLACE FUNCTION public.catalog_transition(p_store uuid,p_expected text,p_next text) RETURNS public.tenant_registry
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result public.tenant_registry; actual_next text:=p_next; dynamic boolean;
BEGIN
 SELECT slot ~ '^(pro|enterprise)_[0-9a-f]{32}$' INTO dynamic FROM public.tenant_registry WHERE store_id=p_store FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown tenant'; END IF;
 IF NOT coalesce((p_expected='PROVISIONING' AND p_next IN ('ACTIVE','FAILED')) OR (p_expected='ACTIVE' AND p_next='SUSPENDED') OR (p_expected='SUSPENDED' AND p_next IN ('ACTIVE','OFFBOARDED')) OR (dynamic AND p_expected='FAILED' AND p_next='PROVISIONING'),false) THEN RAISE EXCEPTION 'Invalid state transition'; END IF;
 IF dynamic AND ((p_expected='SUSPENDED' AND p_next='ACTIVE') OR (p_expected='FAILED' AND p_next='PROVISIONING')) THEN
  IF NOT EXISTS(SELECT 1 FROM public.catalog_worker WHERE worker_id IS NOT NULL AND heartbeat>now()-interval '90 seconds') THEN RAISE EXCEPTION 'Worker unavailable'; END IF;
  actual_next:='PROVISIONING';
 END IF;
 UPDATE public.tenant_registry SET status=actual_next,updated_at=now() WHERE store_id=p_store AND status=p_expected RETURNING * INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'State conflict'; END IF;
 RETURN result;
END $$;
COMMIT;
