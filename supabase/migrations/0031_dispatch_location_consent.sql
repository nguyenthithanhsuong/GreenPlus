ALTER TABLE public.gp_shipper_availability
 ADD COLUMN dispatch_latitude double precision CHECK(dispatch_latitude BETWEEN -90 AND 90),
 ADD COLUMN dispatch_longitude double precision CHECK(dispatch_longitude BETWEEN -180 AND 180),
 ADD COLUMN dispatch_accuracy_m double precision CHECK(dispatch_accuracy_m > 0 AND dispatch_accuracy_m <= 100),
 ADD COLUMN dispatch_captured_at timestamptz,
 ADD COLUMN dispatch_recorded_at timestamptz,
 ADD COLUMN dispatch_stopped_at timestamptz;

CREATE FUNCTION public.gp_fence_off_duty_position() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT NEW.available OR NOT OLD.available THEN
  NEW.dispatch_latitude := NULL;
  NEW.dispatch_longitude := NULL;
  NEW.dispatch_accuracy_m := NULL;
  NEW.dispatch_captured_at := NULL;
  NEW.dispatch_recorded_at := NULL;
  NEW.dispatch_stopped_at := clock_timestamp();
 END IF;
 RETURN NEW;
END; $$;

CREATE TRIGGER gp_fence_off_duty_position BEFORE UPDATE OF available ON public.gp_shipper_availability
 FOR EACH ROW EXECUTE FUNCTION public.gp_fence_off_duty_position();

CREATE FUNCTION public.gp_write_dispatch_fix(
 p_actor uuid,p_store uuid,p_lat double precision,p_lon double precision,p_accuracy double precision,
 p_captured_at timestamptz,p_stop boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_state public.gp_shipper_availability%ROWTYPE; received_at timestamptz;
BEGIN
 SELECT a.* INTO current_state FROM public.gp_shipper_availability a
 JOIN public.store_members m ON m.store_id=a.store_id AND m.user_id=a.user_id AND m.status='active'
 JOIN public.users u ON u.user_id=a.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=a.store_id AND s.status='active'
 WHERE a.user_id=p_actor AND a.store_id=p_store AND a.available
 FOR UPDATE OF a FOR SHARE OF m,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Dispatch availability required' USING ERRCODE='42501'; END IF;
 received_at := clock_timestamp();
 IF p_stop IS TRUE THEN
  UPDATE public.gp_shipper_availability SET dispatch_latitude=NULL,dispatch_longitude=NULL,dispatch_accuracy_m=NULL,
   dispatch_captured_at=NULL,dispatch_recorded_at=NULL,dispatch_stopped_at=received_at
  WHERE user_id=p_actor AND store_id=p_store;
  RETURN jsonb_build_object('stopped',true);
 END IF;
 IF p_stop IS NULL OR p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90
    OR p_lon IS NULL OR p_lon NOT BETWEEN -180 AND 180
    OR p_accuracy IS NULL OR NOT (p_accuracy > 0 AND p_accuracy <= 100)
    OR p_captured_at IS NULL OR p_captured_at < received_at-interval '30 seconds'
    OR p_captured_at > received_at+interval '5 seconds'
    OR p_captured_at <= coalesce(current_state.dispatch_stopped_at,current_state.updated_at)+interval '5 seconds' THEN
  RAISE EXCEPTION 'Invalid dispatch fix' USING ERRCODE='22023';
 END IF;
 IF current_state.dispatch_captured_at = p_captured_at AND current_state.dispatch_latitude=p_lat
    AND current_state.dispatch_longitude=p_lon AND current_state.dispatch_accuracy_m=p_accuracy THEN
  RETURN jsonb_build_object('accepted',true,'recorded_at',current_state.dispatch_recorded_at);
 END IF;
 IF current_state.dispatch_captured_at >= p_captured_at THEN
  RAISE EXCEPTION 'Out-of-order dispatch fix' USING ERRCODE='22023';
 END IF;
 IF current_state.dispatch_recorded_at > received_at-interval '5 seconds' THEN
  RAISE EXCEPTION 'Dispatch fix too frequent' USING ERRCODE='P0001';
 END IF;
 UPDATE public.gp_shipper_availability SET dispatch_latitude=p_lat,dispatch_longitude=p_lon,dispatch_accuracy_m=p_accuracy,
  dispatch_captured_at=p_captured_at,dispatch_recorded_at=received_at
 WHERE user_id=p_actor AND store_id=p_store;
 RETURN jsonb_build_object('accepted',true,'recorded_at',received_at);
END; $$;

CREATE FUNCTION public.gp_staff_dispatch_candidates(p_actor uuid,p_store uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE items jsonb; pickup jsonb;
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
  JOIN public.roles r ON r.role_id=u.role_id AND (r.is_manager IS TRUE OR r.is_employee IS TRUE) AND r.is_admin IS NOT TRUE
  JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
  WHERE m.store_id=p_store AND m.user_id=p_actor AND m.status='active'
 ) THEN RAISE EXCEPTION 'Store access denied' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('latitude',s.latitude,'longitude',s.longitude,'name',s.name)
 INTO pickup FROM public.stores s WHERE s.store_id=p_store AND s.status='active';
 SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.available DESC,c.shipper_name,c.user_id),'[]'::jsonb) INTO items
 FROM (
  SELECT u.user_id,u.name AS shipper_name,coalesce(a.available,false) AS available,
   (SELECT count(*) FROM public.deliveries d WHERE d.employee_id=u.user_id AND d.store_id=p_store
     AND d.status IN ('assigned','picked_up','delivering')) AS active_deliveries,
   CASE WHEN a.available AND a.dispatch_captured_at>now()-interval '45 seconds'
     AND a.dispatch_recorded_at>now()-interval '45 seconds'
     THEN jsonb_build_object('latitude',a.dispatch_latitude,'longitude',a.dispatch_longitude,
      'accuracy_m',a.dispatch_accuracy_m,'recorded_at',a.dispatch_recorded_at,'captured_at',a.dispatch_captured_at)
   END AS position
  FROM public.store_members m
  JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
  JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
  LEFT JOIN public.gp_shipper_availability a ON a.store_id=m.store_id AND a.user_id=m.user_id
  WHERE m.store_id=p_store AND m.status='active'
  ORDER BY a.available DESC NULLS LAST,u.name,u.user_id LIMIT 100
 ) c;
 RETURN jsonb_build_object('pickup',pickup,'items',items);
END; $$;

REVOKE ALL ON FUNCTION public.gp_fence_off_duty_position(),
 public.gp_write_dispatch_fix(uuid,uuid,double precision,double precision,double precision,timestamptz,boolean),
 public.gp_staff_dispatch_candidates(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
 public.gp_write_dispatch_fix(uuid,uuid,double precision,double precision,double precision,timestamptz,boolean),
 public.gp_staff_dispatch_candidates(uuid,uuid) TO service_role;
