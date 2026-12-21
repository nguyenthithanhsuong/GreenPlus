CREATE OR REPLACE FUNCTION public.ai_decide_promotion(
 p_store uuid,p_suggestion uuid,p_actor uuid,p_decision text,p_discount numeric DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE suggestion public.promotion_suggestions%ROWTYPE; actual_discount numeric; saved_discount numeric;
 day_local date; stock_line record; sellable bigint := 0; last_stock_expiry date;
 effective_start timestamptz; effective_end timestamptz; decision_time timestamptz;
BEGIN
 IF p_decision IS NULL OR p_decision NOT IN ('accepted','rejected') THEN
  RAISE EXCEPTION 'Invalid decision' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_manager IS TRUE AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
 WHERE m.store_id=p_store AND m.user_id=p_actor AND m.status='active'
 FOR SHARE OF m,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active Manager membership required' USING ERRCODE='42501'; END IF;
 SELECT * INTO suggestion FROM public.promotion_suggestions WHERE store_id=p_store AND id=p_suggestion FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Suggestion not found' USING ERRCODE='P0002'; END IF;
 actual_discount := coalesce(p_discount,suggestion.suggested_discount_pct);
 IF suggestion.status<>'pending' THEN
  IF suggestion.status=p_decision AND suggestion.decided_by=p_actor THEN
   IF p_decision='rejected' THEN RETURN jsonb_build_object('status',p_decision,'suggestion_id',p_suggestion); END IF;
   SELECT discount_value INTO saved_discount FROM public.promotions WHERE store_id=p_store AND suggestion_id=p_suggestion;
   IF FOUND AND saved_discount=actual_discount THEN
    RETURN jsonb_build_object('status',p_decision,'suggestion_id',p_suggestion);
   END IF;
  END IF;
  RAISE EXCEPTION 'Suggestion already decided' USING ERRCODE='23514';
 END IF;
 decision_time := clock_timestamp();
 IF p_decision='accepted' THEN
  IF NOT (actual_discount>0 AND actual_discount<=50) THEN
   RAISE EXCEPTION 'Discount out of approved range' USING ERRCODE='22023';
  END IF;
  effective_start := greatest(decision_time,suggestion.suggested_start_at);
  effective_end := suggestion.suggested_end_at;
  IF effective_end<=effective_start OR effective_end>decision_time+interval '7 days' THEN
   RAISE EXCEPTION 'Promotion window is no longer valid' USING ERRCODE='23514';
  END IF;
  day_local := (decision_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  PERFORM 1 FROM public.products WHERE product_id=suggestion.product_id AND store_id=p_store AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product is not available in this store' USING ERRCODE='23514'; END IF;
  FOR stock_line IN
   SELECT b.expire_date,i.quantity_available FROM public.batches b
   JOIN public.inventory i ON i.batch_id=b.batch_id AND i.store_id=b.store_id
   WHERE b.store_id=p_store AND b.product_id=suggestion.product_id AND b.status='available'
    AND (suggestion.batch_id IS NULL OR b.batch_id=suggestion.batch_id)
    AND b.expire_date>=day_local AND i.quantity_available>0
   ORDER BY b.batch_id,i.inventory_id FOR SHARE OF b,i
  LOOP
   sellable := sellable + stock_line.quantity_available;
   last_stock_expiry := greatest(last_stock_expiry,stock_line.expire_date);
  END LOOP;
  IF sellable<=0 OR last_stock_expiry IS NULL OR
    effective_end > ((last_stock_expiry+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') THEN
   RAISE EXCEPTION 'Stock or expiry no longer supports this suggestion' USING ERRCODE='23514';
  END IF;
 END IF;
 UPDATE public.promotion_suggestions SET status=p_decision,decided_by=p_actor,decided_at=decision_time
 WHERE store_id=p_store AND id=p_suggestion;
 IF p_decision='accepted' THEN
  INSERT INTO public.promotions(store_id,scope,product_id,batch_id,discount_type,discount_value,start_at,end_at,source,suggestion_id,status,created_by)
  VALUES(p_store,CASE WHEN suggestion.batch_id IS NULL THEN 'product' ELSE 'batch' END,
   suggestion.product_id,suggestion.batch_id,'percentage',actual_discount,effective_start,effective_end,
   'ai_suggestion',p_suggestion,'active',p_actor);
 END IF;
 INSERT INTO public.audit_logs(store_id,actor_id,action,entity,entity_id,before_data,after_data)
 VALUES(p_store,p_actor,'ai.promotion.'||p_decision,'promotion_suggestion',p_suggestion,
  jsonb_build_object('status','pending'),jsonb_build_object('status',p_decision,'discount',CASE WHEN p_decision='accepted' THEN actual_discount END));
 RETURN jsonb_build_object('status',p_decision,'suggestion_id',p_suggestion);
END; $$;

REVOKE ALL ON FUNCTION public.ai_decide_promotion(uuid,uuid,uuid,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_decide_promotion(uuid,uuid,uuid,text,numeric) TO service_role;
