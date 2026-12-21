-- Manual review: tenant-scoped background jobs and privacy cleanup.
BEGIN;
CREATE TABLE public.gp_ai_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 store_id uuid NOT NULL REFERENCES public.stores(store_id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('seed','forecast','promotion','complaints')),
 dedupe_key text NOT NULL,
 subject_ids uuid[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','succeeded','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_token uuid,
 lease_until timestamptz,
 last_error text,
 runtime text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 completed_at timestamptz,
 UNIQUE(store_id,kind,dedupe_key),
 CHECK((status='running')=(lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX gp_ai_jobs_due_idx ON public.gp_ai_jobs(store_id,due_at,id) WHERE status IN ('pending','running');
ALTER TABLE public.gp_ai_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gp_ai_jobs FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.gp_maintenance_scope(p_store uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claims jsonb := nullif(current_setting('request.jwt.claims',true),'')::jsonb;
BEGIN
 IF p_store IS NULL OR (claims->>'role'='greenplus_canonical_write' AND
    (claims->>'store_id') IS DISTINCT FROM p_store::text) THEN
  RAISE EXCEPTION 'Maintenance scope denied' USING ERRCODE='42501';
 END IF;
END; $$;

CREATE FUNCTION public.gp_cleanup_live_positions(p_store uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE delivery_count integer; dispatch_count integer;
BEGIN
 PERFORM public.gp_maintenance_scope(p_store);
 DELETE FROM public.gp_delivery_positions p WHERE p.store_id=p_store AND
  (p.recorded_at<=clock_timestamp()-interval '45 seconds' OR p.captured_at IS NULL OR
   p.captured_at<=clock_timestamp()-interval '45 seconds' OR NOT EXISTS (
    SELECT 1 FROM public.deliveries d JOIN public.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
    JOIN public.store_members m ON m.store_id=d.store_id AND m.user_id=d.employee_id AND m.status='active'
    JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
    JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
    JOIN public.stores s ON s.store_id=d.store_id AND s.status='active'
    WHERE d.delivery_id=p.delivery_id AND d.store_id=p_store AND d.employee_id=p.shipper_id
      AND d.status='delivering' AND o.status='delivering'));
 GET DIAGNOSTICS delivery_count=ROW_COUNT;
 UPDATE public.gp_shipper_availability a SET dispatch_latitude=NULL,dispatch_longitude=NULL,
  dispatch_accuracy_m=NULL,dispatch_recorded_at=NULL,dispatch_captured_at=NULL
 WHERE a.store_id=p_store AND (a.dispatch_latitude IS NOT NULL OR a.dispatch_longitude IS NOT NULL)
 AND (NOT a.available OR a.dispatch_recorded_at IS NULL OR a.dispatch_captured_at IS NULL OR
  a.dispatch_recorded_at<=clock_timestamp()-interval '45 seconds' OR a.dispatch_captured_at<=clock_timestamp()-interval '45 seconds'
  OR NOT EXISTS(SELECT 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
   JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
   JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
   WHERE m.store_id=p_store AND m.user_id=a.user_id AND m.status='active'));
 GET DIAGNOSTICS dispatch_count=ROW_COUNT;
 RETURN jsonb_build_object('delivery_deleted',delivery_count,'dispatch_cleared',dispatch_count);
END; $$;

-- Daily seed is transactional and idempotent. Forecast chunks never contain private customer data.
CREATE FUNCTION public.gp_seed_ai_jobs(p_store uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE business_day date := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
 seed_id uuid; seeded integer := 0; complaints_count integer := 0;
BEGIN
 PERFORM public.gp_maintenance_scope(p_store);
 PERFORM public.gp_cleanup_live_positions(p_store);
 IF NOT EXISTS(SELECT 1 FROM public.stores WHERE store_id=p_store AND status='active') THEN
  RETURN jsonb_build_object('active',false,'forecasts',0,'complaints',0);
 END IF;
 INSERT INTO public.gp_ai_jobs(store_id,kind,dedupe_key,status,completed_at)
 VALUES(p_store,'seed',business_day::text,'succeeded',clock_timestamp())
 ON CONFLICT DO NOTHING RETURNING id INTO seed_id;
 IF seed_id IS NOT NULL THEN
  INSERT INTO public.gp_ai_jobs(store_id,kind,dedupe_key,subject_ids)
  SELECT p_store,'forecast',business_day::text||':'||chunk,array_agg(batch_id ORDER BY batch_id)
  FROM (SELECT b.batch_id,(row_number() OVER(ORDER BY b.batch_id)-1)/20 AS chunk
   FROM public.batches b JOIN public.products p ON p.product_id=b.product_id AND p.store_id=b.store_id
   WHERE b.store_id=p_store AND p.status='active' AND b.status='available') q
  GROUP BY chunk ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS seeded=ROW_COUNT;
 END IF;
 -- Complaints themselves are durable; recover submissions even if their immediate classification crashed.
 INSERT INTO public.gp_ai_jobs(store_id,kind,dedupe_key,subject_ids)
 SELECT p_store,'complaints',c.complaint_id::text,ARRAY[c.complaint_id]
 FROM public.complaints c JOIN public.orders o ON o.order_id=c.order_id AND o.store_id=c.store_id AND o.user_id=c.user_id
 WHERE c.store_id=p_store AND c.status='pending'
 AND NOT EXISTS(SELECT 1 FROM public.ai_complaint_triage t WHERE t.complaint_id=c.complaint_id AND t.store_id=p_store)
 AND NOT EXISTS(SELECT 1 FROM public.gp_ai_jobs j WHERE j.store_id=p_store AND j.kind='complaints' AND j.dedupe_key=c.complaint_id::text)
 ORDER BY c.created_at,c.complaint_id LIMIT 100 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS complaints_count=ROW_COUNT;
 -- Exhausted leases cannot remain permanently running.
 UPDATE public.gp_ai_jobs SET status='failed',lease_token=NULL,lease_until=NULL,last_error='attempt_limit',completed_at=clock_timestamp()
 WHERE store_id=p_store AND status='running' AND attempts>=5 AND lease_until<=clock_timestamp();
 RETURN jsonb_build_object('active',true,'forecasts',seeded,'complaints',complaints_count);
END; $$;

CREATE FUNCTION public.gp_claim_ai_job(p_store uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.gp_ai_jobs%ROWTYPE; payload jsonb;
 business_day date := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
BEGIN
 PERFORM public.gp_maintenance_scope(p_store);
 IF NOT EXISTS(SELECT 1 FROM public.stores WHERE store_id=p_store AND status='active') THEN RETURN NULL; END IF;
 SELECT * INTO job FROM public.gp_ai_jobs
 WHERE store_id=p_store AND kind<>'seed' AND attempts<5 AND due_at<=clock_timestamp()
 AND (status='pending' OR (status='running' AND lease_until<=clock_timestamp()))
 ORDER BY due_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.gp_ai_jobs SET status='running',attempts=attempts+1,lease_token=gen_random_uuid(),
 lease_until=clock_timestamp()+interval '90 seconds',last_error=NULL WHERE id=job.id RETURNING * INTO job;
 IF job.kind='complaints' THEN
  SELECT jsonb_build_object('store_id',p_store,'text',left(c.type||': '||c.description,3000)) INTO payload
  FROM public.complaints c JOIN public.orders o ON o.order_id=c.order_id AND o.store_id=c.store_id AND o.user_id=c.user_id
  WHERE c.store_id=p_store AND c.complaint_id=job.subject_ids[1] AND c.status='pending'
  AND NOT EXISTS(SELECT 1 FROM public.ai_complaint_triage t WHERE t.complaint_id=c.complaint_id);
 ELSIF job.kind='forecast' THEN
  SELECT jsonb_build_object('store_id',p_store,'as_of',business_day,'items',coalesce(jsonb_agg(
    jsonb_build_object('product_id',p.product_id,'batch_id',b.batch_id,'name',p.name,
     'available',coalesce((SELECT sum(i.quantity_available) FROM public.inventory i
       WHERE i.store_id=p_store AND i.batch_id=b.batch_id),0),
     'expires_at',b.expire_date,'history',coalesce((SELECT jsonb_agg(jsonb_build_object('day',h.day,'quantity',h.quantity) ORDER BY h.day)
       FROM (SELECT (o.order_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,sum(oi.quantity) AS quantity
        FROM public.orders o JOIN public.order_items oi ON oi.order_id=o.order_id AND oi.store_id=o.store_id
        WHERE o.store_id=p_store AND o.status='completed' AND oi.product_id=p.product_id
         AND o.order_date >= clock_timestamp()-interval '90 days'
        GROUP BY 1) h),'[]'::jsonb)) ORDER BY b.batch_id),'[]'::jsonb)) INTO payload
  FROM public.batches b JOIN public.products p ON p.product_id=b.product_id AND p.store_id=b.store_id
  WHERE b.store_id=p_store AND b.batch_id=ANY(job.subject_ids) AND b.status='available' AND p.status='active';
  IF jsonb_array_length(payload->'items')=0 THEN payload:=NULL; END IF;
 ELSE
  SELECT jsonb_build_object('store_id',p_store,'product_id',f.product_id,'batch_id',b.batch_id,
   'available',coalesce((SELECT sum(i.quantity_available) FROM public.inventory i WHERE i.store_id=p_store AND i.batch_id=b.batch_id),0),
   'expiry_days',b.expire_date-business_day,'daily_demand',f.predicted_daily_units,'confidence',f.confidence) INTO payload
  FROM public.ai_forecasts f JOIN public.batches b ON b.batch_id=f.batch_id AND b.store_id=f.store_id AND b.product_id=f.product_id
  JOIN public.products p ON p.product_id=f.product_id AND p.store_id=f.store_id
  WHERE f.store_id=p_store AND f.id=job.subject_ids[1] AND b.status='available' AND p.status='active'
   AND b.expire_date>business_day AND f.created_at>clock_timestamp()-interval '1 day'
   AND NOT EXISTS(SELECT 1 FROM public.promotion_suggestions s WHERE s.store_id=p_store AND s.batch_id=b.batch_id AND s.status='pending' AND s.suggested_end_at>clock_timestamp());
 END IF;
 IF payload IS NULL THEN
  UPDATE public.gp_ai_jobs SET status='succeeded',completed_at=clock_timestamp(),lease_token=NULL,lease_until=NULL,runtime='skipped' WHERE id=job.id;
  RETURN jsonb_build_object('skipped',true);
 END IF;
 RETURN jsonb_build_object('id',job.id,'kind',job.kind,'lease',job.lease_token,'payload',payload);
END; $$;

-- Completion and side effects are one transaction. A reclaimed lease cannot write.
CREATE FUNCTION public.gp_finish_ai_job(p_store uuid,p_job uuid,p_lease uuid,p_result jsonb,p_failed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.gp_ai_jobs%ROWTYPE; row_data jsonb; forecast_id uuid; batch uuid; product uuid; expiry date; stock bigint;
 starts timestamptz; ends timestamptz; runtime_name text; count_written integer:=0;
BEGIN
 PERFORM public.gp_maintenance_scope(p_store);
 SELECT * INTO job FROM public.gp_ai_jobs WHERE store_id=p_store AND id=p_job FOR UPDATE;
 IF NOT FOUND OR job.status<>'running' OR job.lease_token IS DISTINCT FROM p_lease OR job.lease_until<=clock_timestamp() THEN
  RAISE EXCEPTION 'Job lease expired or denied' USING ERRCODE='42501';
 END IF;
 IF p_failed IS TRUE THEN
  UPDATE public.gp_ai_jobs SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,
   lease_token=NULL,lease_until=NULL,last_error='worker_failure',
   due_at=clock_timestamp()+make_interval(secs=>least(3600,60*(2^attempts)::integer)),
   completed_at=CASE WHEN attempts>=5 THEN clock_timestamp() ELSE NULL END WHERE id=p_job;
  RETURN jsonb_build_object('status',CASE WHEN job.attempts>=5 THEN 'failed' ELSE 'retry' END);
 END IF;
 IF p_failed IS DISTINCT FROM false OR jsonb_typeof(p_result) IS DISTINCT FROM 'object' OR
    NOT EXISTS(SELECT 1 FROM public.stores WHERE store_id=p_store AND status='active') THEN
  RAISE EXCEPTION 'Invalid job result';
 END IF;
 runtime_name:=p_result->>'runtime';
 IF runtime_name IS NULL OR runtime_name NOT IN ('serverless','fastapi') THEN RAISE EXCEPTION 'Invalid job runtime'; END IF;
 IF job.kind='complaints' THEN
  IF p_result->>'mode' IS DISTINCT FROM 'transparent_rules' OR p_result->'requires_human_review' IS DISTINCT FROM 'true'::jsonb
     OR coalesce(p_result->>'category','') NOT IN ('safety','delivery','quality','payment','order','other') THEN
   RAISE EXCEPTION 'Invalid complaint classification';
  END IF;
  INSERT INTO public.ai_complaint_triage(store_id,complaint_id,category,priority,confidence,model_version)
  SELECT p_store,c.complaint_id,p_result->>'category',p_result->>'priority',(p_result->>'confidence')::numeric,'transparent_rules'
  FROM public.complaints c WHERE c.store_id=p_store AND c.complaint_id=job.subject_ids[1] AND c.status='pending'
  ON CONFLICT(complaint_id) DO NOTHING;
  GET DIAGNOSTICS count_written=ROW_COUNT;
 ELSIF job.kind='forecast' THEN
  IF p_result->>'store_id' IS DISTINCT FROM p_store::text OR jsonb_typeof(p_result->'items') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_result->'items') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid forecast result'; END IF;
  IF (SELECT count(DISTINCT v->>'batch_id') FROM jsonb_array_elements(p_result->'items') v)<>jsonb_array_length(p_result->'items')
   THEN RAISE EXCEPTION 'Duplicate forecast batch'; END IF;
  FOR row_data IN SELECT value FROM jsonb_array_elements(p_result->'items') LOOP
   batch:=(row_data->>'batch_id')::uuid; product:=(row_data->>'product_id')::uuid;
   IF row_data->>'store_id' IS DISTINCT FROM p_store::text OR batch IS NULL OR NOT batch=ANY(job.subject_ids)
     OR NOT EXISTS(SELECT 1 FROM public.batches b WHERE b.store_id=p_store AND b.batch_id=batch AND b.product_id=product)
    THEN RAISE EXCEPTION 'Forecast subject denied' USING ERRCODE='42501'; END IF;
   INSERT INTO public.ai_forecasts(store_id,product_id,batch_id,available,predicted_daily_units,predicted_14d_units,
    predicted_stockout_date,days_to_expiry,training_days,validation_mae,confidence,model_version)
   VALUES(p_store,product,batch,(row_data->>'available')::integer,(row_data->>'predicted_daily_units')::numeric,
    (row_data->>'predicted_14d_units')::numeric,(row_data->>'stockout_date')::date,(row_data->>'days_to_expiry')::integer,
    (row_data->>'training_days')::integer,(row_data->>'validation_mae')::numeric,row_data->>'confidence',row_data->>'model_version')
   RETURNING id INTO forecast_id;
   -- A job can never activate a promotion. Each recommendation gets its own durable lease.
   INSERT INTO public.gp_ai_jobs(store_id,kind,dedupe_key,subject_ids)
   VALUES(p_store,'promotion',job.dedupe_key||':'||batch::text,ARRAY[forecast_id]) ON CONFLICT DO NOTHING;
   INSERT INTO public.inventory_alerts(store_id,product_id,batch_id,type,severity,days_to_expiry,predicted_stockout_date,model_version)
   SELECT p_store,product,batch,a.kind,
    CASE WHEN a.kind='near_expiry' AND (row_data->>'days_to_expiry')::integer<=2 THEN 'high' ELSE 'medium' END,
    (row_data->>'days_to_expiry')::integer,(row_data->>'stockout_date')::date,row_data->>'model_version'
   FROM (SELECT DISTINCT value AS kind FROM jsonb_array_elements_text(row_data->'alerts')) a
   WHERE a.kind IN ('low_stock','near_expiry','overstock') AND NOT EXISTS(
    SELECT 1 FROM public.inventory_alerts i WHERE i.store_id=p_store AND i.batch_id=batch AND i.product_id=product AND i.type=a.kind AND i.status='open');
   count_written:=count_written+1;
  END LOOP;
 ELSIF job.kind='promotion' THEN
  IF p_result->'eligible' IS DISTINCT FROM 'false'::jsonb THEN
   SELECT b.batch_id,b.product_id,b.expire_date INTO batch,product,expiry FROM public.ai_forecasts f
   JOIN public.batches b ON b.batch_id=f.batch_id AND b.store_id=f.store_id AND b.product_id=f.product_id
   JOIN public.products p ON p.product_id=b.product_id AND p.store_id=b.store_id
   WHERE f.store_id=p_store AND f.id=job.subject_ids[1] AND b.status='available' AND p.status='active' FOR SHARE OF b,p;
   IF FOUND THEN
    PERFORM 1 FROM public.inventory i WHERE i.store_id=p_store AND i.batch_id=batch FOR SHARE;
    SELECT coalesce(sum(i.quantity_available),0) INTO stock FROM public.inventory i WHERE i.store_id=p_store AND i.batch_id=batch;
    IF p_result->>'store_id' IS DISTINCT FROM p_store::text OR p_result->>'batch_id' IS DISTINCT FROM batch::text
      OR p_result->>'product_id' IS DISTINCT FROM product::text OR p_result->'approval_required' IS DISTINCT FROM 'true'::jsonb
      OR coalesce((p_result->>'suggested_discount_pct')::numeric,0) NOT BETWEEN 1 AND 25 THEN
     RAISE EXCEPTION 'Invalid promotion result';
    END IF;
    starts:=(p_result->>'suggested_start_at')::timestamptz;
    ends:=least((p_result->>'suggested_end_at')::timestamptz,((expiry+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'));
    IF stock>0 AND starts IS NOT NULL AND ends IS NOT NULL AND starts<=clock_timestamp()+interval '5 minutes'
     AND ends>greatest(clock_timestamp(),starts) AND ends-starts<=interval '7 days' THEN
     UPDATE public.promotion_suggestions SET status='expired' WHERE store_id=p_store AND batch_id=batch AND status='pending' AND suggested_end_at<=clock_timestamp();
     INSERT INTO public.promotion_suggestions(store_id,product_id,batch_id,suggested_discount_pct,suggested_start_at,suggested_end_at,reason,expected_sell_through,model_version)
     VALUES(p_store,product,batch,(p_result->>'suggested_discount_pct')::numeric,starts,ends,p_result->>'reason',
      (p_result->>'expected_sell_through')::numeric,p_result->>'model_version') ON CONFLICT DO NOTHING;
     GET DIAGNOSTICS count_written=ROW_COUNT;
    END IF;
   END IF;
  END IF;
 ELSE RAISE EXCEPTION 'Unsupported job kind';
 END IF;
 UPDATE public.gp_ai_jobs SET status='succeeded',completed_at=clock_timestamp(),runtime=runtime_name,
  lease_token=NULL,lease_until=NULL WHERE id=p_job;
 RETURN jsonb_build_object('status','succeeded','written',count_written);
END; $$;

-- Requeue a dead letter only by an explicit trusted maintenance operation.
CREATE FUNCTION public.gp_retry_ai_job(p_store uuid,p_job uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.gp_maintenance_scope(p_store);
 UPDATE public.gp_ai_jobs SET status='pending',attempts=0,due_at=clock_timestamp(),completed_at=NULL,last_error=NULL
 WHERE store_id=p_store AND id=p_job AND status='failed';
 RETURN FOUND;
END; $$;

REVOKE ALL ON FUNCTION public.gp_maintenance_scope(uuid),public.gp_cleanup_live_positions(uuid),public.gp_seed_ai_jobs(uuid),
 public.gp_claim_ai_job(uuid),public.gp_finish_ai_job(uuid,uuid,uuid,jsonb,boolean),public.gp_retry_ai_job(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_cleanup_live_positions(uuid),public.gp_seed_ai_jobs(uuid),public.gp_claim_ai_job(uuid),
 public.gp_finish_ai_job(uuid,uuid,uuid,jsonb,boolean),public.gp_retry_ai_job(uuid,uuid) TO service_role;
DO $gateway$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='greenplus_canonical_write') THEN
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.gp_cleanup_live_positions(uuid),public.gp_seed_ai_jobs(uuid),public.gp_claim_ai_job(uuid),public.gp_finish_ai_job(uuid,uuid,uuid,jsonb,boolean),public.gp_retry_ai_job(uuid,uuid) TO greenplus_canonical_write';
 END IF;
END; $gateway$;

-- Previous Online submission omitted store_id. Recover only unambiguous owned order rows.
UPDATE public.complaints c SET store_id=o.store_id FROM public.orders o
 WHERE c.store_id IS NULL AND o.order_id=c.order_id AND o.user_id=c.user_id AND o.store_id IS NOT NULL;

CREATE FUNCTION public.gp_submit_complaint(p_store uuid,p_actor uuid,p_order uuid,p_type text,p_description text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved public.complaints%ROWTYPE;
BEGIN
 IF p_type IS NULL OR p_type NOT IN ('quality','damaged','missing_items','wrong_item','late_delivery','other') OR
    p_description IS NULL OR char_length(btrim(p_description)) NOT BETWEEN 10 AND 3000 THEN
  RAISE EXCEPTION 'Invalid complaint' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.orders o JOIN public.users u ON u.user_id=o.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_customer IS TRUE AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=o.store_id AND s.status='active'
 WHERE o.store_id=p_store AND o.user_id=p_actor AND o.order_id=p_order FOR SHARE OF o,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.complaints(store_id,user_id,order_id,type,description,status)
 VALUES(p_store,p_actor,p_order,p_type,btrim(p_description),'pending') RETURNING * INTO saved;
 INSERT INTO public.gp_ai_jobs(store_id,kind,dedupe_key,subject_ids)
 VALUES(p_store,'complaints',saved.complaint_id::text,ARRAY[saved.complaint_id]);
 RETURN jsonb_build_object('complaintId',saved.complaint_id,'userId',saved.user_id,'orderId',saved.order_id,
  'type',saved.type,'description',saved.description,'status',saved.status,'createdAt',saved.created_at,
  'resolvedAt',saved.resolved_at,'rejectReason',saved.reject_reason);
END; $$;
CREATE FUNCTION public.gp_list_complaints(p_store uuid,p_actor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('complaintId',c.complaint_id,'userId',c.user_id,'orderId',c.order_id,
  'type',c.type,'description',c.description,'status',c.status,'createdAt',c.created_at,
  'resolvedAt',c.resolved_at,'rejectReason',c.reject_reason) ORDER BY c.created_at DESC),'[]'::jsonb)
 FROM (SELECT co.* FROM public.complaints co JOIN public.orders o ON o.order_id=co.order_id AND o.store_id=co.store_id AND o.user_id=co.user_id
 JOIN public.users u ON u.user_id=co.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_customer IS TRUE AND r.is_admin IS NOT TRUE
 WHERE co.store_id=p_store AND co.user_id=p_actor ORDER BY co.created_at DESC LIMIT 200) c;
$$;
REVOKE ALL ON FUNCTION public.gp_submit_complaint(uuid,uuid,uuid,text,text),public.gp_list_complaints(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_submit_complaint(uuid,uuid,uuid,text,text),public.gp_list_complaints(uuid,uuid) TO service_role;
COMMIT;
NOTIFY pgrst,'reload schema';
