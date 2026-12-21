ALTER TABLE public.gp_delivery_positions
  ADD COLUMN captured_at timestamptz,
  ADD COLUMN accuracy_m double precision,
  ADD CONSTRAINT gp_delivery_position_accuracy CHECK (accuracy_m > 0 AND accuracy_m <= 100);

ALTER TABLE public.deliveries ADD COLUMN gp_location_stopped_at timestamptz;

-- Retire the path that accepts a location without capture time or accuracy.
REVOKE EXECUTE ON FUNCTION public.gp_publish_delivery_position(uuid,uuid,double precision,double precision) FROM service_role;

CREATE FUNCTION public.gp_write_delivery_fix(
  p_user uuid, p_order uuid, p_lat double precision, p_lon double precision,
  p_accuracy double precision, p_captured_at timestamptz, p_stop boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  delivery public.deliveries%ROWTYPE;
  received_at timestamptz;
  previous public.gp_delivery_positions%ROWTYPE;
BEGIN
  IF p_stop IS NULL THEN RAISE EXCEPTION 'Missing sharing intent' USING ERRCODE='22023'; END IF;
  SELECT d.* INTO delivery FROM public.deliveries d
  JOIN public.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
  JOIN public.store_members m ON m.store_id=d.store_id AND m.user_id=p_user AND m.status='active'
  JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
  JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper
  JOIN public.stores s ON s.store_id=d.store_id AND s.status='active'
  WHERE d.order_id=p_order AND d.employee_id=p_user AND d.status='delivering' AND o.status='delivering'
  FOR UPDATE OF d FOR SHARE OF o,m,u,r,s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery unavailable' USING ERRCODE='P0002'; END IF;

  IF p_stop THEN
    UPDATE public.deliveries SET gp_location_stopped_at=clock_timestamp() WHERE delivery_id=delivery.delivery_id;
    DELETE FROM public.gp_delivery_positions WHERE delivery_id=delivery.delivery_id;
    RETURN jsonb_build_object('stopped',true);
  END IF;

  received_at := clock_timestamp();
  IF p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lon IS NULL OR p_lon NOT BETWEEN -180 AND 180
     OR p_accuracy IS NULL OR NOT (p_accuracy > 0 AND p_accuracy <= 100)
     OR p_captured_at IS NULL OR p_captured_at < received_at - interval '30 seconds'
     OR p_captured_at > received_at + interval '5 seconds'
     OR p_captured_at <= delivery.gp_location_stopped_at + interval '5 seconds' THEN
    RAISE EXCEPTION 'Invalid or expired device fix' USING ERRCODE='22023';
  END IF;
  SELECT * INTO previous FROM public.gp_delivery_positions WHERE delivery_id=delivery.delivery_id;
  IF FOUND AND previous.shipper_id = p_user THEN
    IF previous.captured_at = p_captured_at AND previous.latitude = p_lat
       AND previous.longitude = p_lon AND previous.accuracy_m = p_accuracy THEN
      RETURN jsonb_build_object('accepted',true,'recorded_at',previous.recorded_at);
    END IF;
    IF previous.captured_at >= p_captured_at THEN
      RAISE EXCEPTION 'Out-of-order device fix' USING ERRCODE='22023';
    END IF;
    IF previous.recorded_at > received_at - interval '5 seconds' THEN
      RAISE EXCEPTION 'Position update too frequent' USING ERRCODE='P0001';
    END IF;
  END IF;
  INSERT INTO public.gp_delivery_positions(delivery_id,shipper_id,store_id,latitude,longitude,accuracy_m,captured_at,recorded_at)
  VALUES(delivery.delivery_id,p_user,delivery.store_id,p_lat,p_lon,p_accuracy,p_captured_at,received_at)
  ON CONFLICT(delivery_id) DO UPDATE SET shipper_id=excluded.shipper_id,store_id=excluded.store_id,
    latitude=excluded.latitude,longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,
    captured_at=excluded.captured_at,recorded_at=excluded.recorded_at;
  RETURN jsonb_build_object('accepted',true,'recorded_at',received_at);
END; $$;

REVOKE ALL ON FUNCTION public.gp_write_delivery_fix(uuid,uuid,double precision,double precision,double precision,timestamptz,boolean)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_write_delivery_fix(uuid,uuid,double precision,double precision,double precision,timestamptz,boolean)
  TO service_role;

CREATE OR REPLACE FUNCTION public.gp_read_delivery_position(p_user uuid,p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('latitude',p.latitude,'longitude',p.longitude,'recorded_at',p.recorded_at,
                           'captured_at',p.captured_at,'accuracy_m',p.accuracy_m)
 FROM public.orders o JOIN public.deliveries d ON d.order_id=o.order_id AND d.store_id=o.store_id
 JOIN public.gp_delivery_positions p ON p.delivery_id=d.delivery_id AND p.store_id=d.store_id AND p.shipper_id=d.employee_id
 JOIN public.users u ON u.user_id=o.user_id AND u.status='active' JOIN public.roles r ON r.role_id=u.role_id AND r.is_customer
 JOIN public.store_members m ON m.store_id=d.store_id AND m.user_id=d.employee_id AND m.status='active'
 JOIN public.users sh ON sh.user_id=d.employee_id AND sh.status='active' JOIN public.roles sr ON sr.role_id=sh.role_id AND sr.is_shipper
 JOIN public.stores st ON st.store_id=d.store_id AND st.status='active'
 WHERE o.order_id=p_order AND o.user_id=p_user AND o.status='delivering' AND d.status='delivering'
   AND p.captured_at > now()-interval '45 seconds' AND p.recorded_at > now()-interval '45 seconds'
 ORDER BY p.recorded_at DESC LIMIT 1;
$$;

CREATE FUNCTION public.gp_staff_delivery_locations(p_actor uuid,p_store uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE items jsonb;
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM public.store_members m
  JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
  JOIN public.roles r ON r.role_id=u.role_id AND (r.is_manager IS TRUE OR r.is_employee IS TRUE) AND r.is_admin IS NOT TRUE
  JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
  WHERE m.store_id=p_store AND m.user_id=p_actor AND m.status='active'
 ) THEN RAISE EXCEPTION 'Store access denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(fleet) ORDER BY fleet.order_id),'[]'::jsonb) INTO items FROM (
  SELECT d.order_id,d.status,sh.name AS shipper_name,s.name AS store_name,
    s.latitude AS pickup_latitude,s.longitude AS pickup_longitude,
    o.delivery_latitude AS dropoff_latitude,o.delivery_longitude AS dropoff_longitude,
    CASE WHEN p.delivery_id IS NOT NULL THEN
      jsonb_build_object('latitude',p.latitude,'longitude',p.longitude,'accuracy_m',p.accuracy_m,
                         'recorded_at',p.recorded_at,'captured_at',p.captured_at)
    END AS position
  FROM public.deliveries d JOIN public.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
  JOIN public.stores s ON s.store_id=d.store_id AND s.status='active'
  JOIN public.store_members m ON m.store_id=d.store_id AND m.user_id=d.employee_id AND m.status='active'
  JOIN public.users sh ON sh.user_id=m.user_id AND sh.status='active'
  JOIN public.roles r ON r.role_id=sh.role_id AND r.is_shipper
  LEFT JOIN public.gp_delivery_positions p ON p.delivery_id=d.delivery_id AND p.store_id=d.store_id
    AND p.shipper_id=d.employee_id AND d.status='delivering' AND o.status='delivering'
    AND p.captured_at>now()-interval '45 seconds' AND p.recorded_at>now()-interval '45 seconds'
  WHERE d.store_id=p_store AND d.status IN ('assigned','picked_up','delivering') AND o.status NOT IN ('cancelled','completed')
  ORDER BY d.order_id LIMIT 100
 ) fleet;
 RETURN items;
END; $$;

REVOKE ALL ON FUNCTION public.gp_staff_delivery_locations(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_staff_delivery_locations(uuid,uuid) TO service_role;
