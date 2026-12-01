-- Manual review only. Adds scoped APIs; no historical migrations changed.
BEGIN;
CREATE TABLE public.gp_customer_addresses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80), address text NOT NULL CHECK(length(address) BETWEEN 1 AND 255),
 latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90), longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 is_default boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX gp_address_one_default ON public.gp_customer_addresses(user_id) WHERE is_default;
CREATE TABLE public.gp_shipper_availability (
 user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE, store_id uuid NOT NULL REFERENCES public.stores(store_id),
 available boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,store_id)
);
CREATE TABLE public.gp_delivery_positions (
 delivery_id uuid PRIMARY KEY REFERENCES public.deliveries(delivery_id) ON DELETE CASCADE,
 shipper_id uuid NOT NULL REFERENCES public.users(user_id), store_id uuid NOT NULL REFERENCES public.stores(store_id),
 latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90), longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gp_guest_quota (store_id uuid PRIMARY KEY REFERENCES public.stores(store_id) ON DELETE CASCADE, hour_start timestamptz NOT NULL, attempts integer NOT NULL CHECK(attempts>0));
ALTER TABLE public.ai_knowledge ADD COLUMN guest_visible boolean NOT NULL DEFAULT false;
ALTER TABLE public.gp_customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_shipper_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_delivery_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_guest_quota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gp_customer_addresses,public.gp_shipper_availability,public.gp_delivery_positions,public.gp_guest_quota FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gp_customer_addresses,public.gp_shipper_availability,public.gp_delivery_positions,public.gp_guest_quota TO service_role;
-- Serialize address writes per account, including default selection and deletes.
CREATE FUNCTION public.gp_write_address(p_user uuid,p_id uuid,p_action text,p_label text,p_address text,p_lat double precision,p_lon double precision,p_default boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target uuid; item public.gp_customer_addresses%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.users u JOIN public.roles r ON r.role_id=u.role_id WHERE u.user_id=p_user AND u.status='active' AND r.is_customer=true FOR UPDATE OF u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('save','delete') THEN RAISE EXCEPTION 'Invalid action' USING ERRCODE='22023'; END IF;
 IF p_id IS NOT NULL THEN
  SELECT id INTO target FROM public.gp_customer_addresses WHERE id=p_id AND user_id=p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Address not found' USING ERRCODE='P0002'; END IF;
 END IF;
 IF p_action='delete' THEN
  IF target IS NULL THEN RAISE EXCEPTION 'Address not found' USING ERRCODE='P0002'; END IF;
  DELETE FROM public.gp_customer_addresses WHERE id=target AND user_id=p_user;
  IF NOT EXISTS(SELECT 1 FROM public.gp_customer_addresses WHERE user_id=p_user AND is_default) THEN
   UPDATE public.gp_customer_addresses SET is_default=true WHERE id=(SELECT id FROM public.gp_customer_addresses WHERE user_id=p_user ORDER BY created_at,id LIMIT 1);
  END IF;
  RETURN jsonb_build_object('deleted',true);
 END IF;
 IF p_label IS NULL OR p_address IS NULL OR p_lat IS NULL OR p_lon IS NULL OR p_default IS NULL OR length(trim(p_label)) NOT BETWEEN 1 AND 80 OR length(trim(p_address)) NOT BETWEEN 1 AND 255 OR p_lat NOT BETWEEN -90 AND 90 OR p_lon NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Invalid address' USING ERRCODE='22023'; END IF;
 IF target IS NULL AND (SELECT count(*) FROM public.gp_customer_addresses WHERE user_id=p_user)>=20 THEN RAISE EXCEPTION 'Address limit reached' USING ERRCODE='22023'; END IF;
 IF p_default THEN UPDATE public.gp_customer_addresses SET is_default=false WHERE user_id=p_user AND is_default; END IF;
 IF target IS NULL THEN
  INSERT INTO public.gp_customer_addresses(user_id,label,address,latitude,longitude,is_default) VALUES(p_user,trim(p_label),trim(p_address),p_lat,p_lon,p_default) RETURNING id INTO target;
 ELSE
  UPDATE public.gp_customer_addresses SET label=trim(p_label),address=trim(p_address),latitude=p_lat,longitude=p_lon,is_default=p_default WHERE id=target AND user_id=p_user;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gp_customer_addresses WHERE user_id=p_user AND is_default) THEN UPDATE public.gp_customer_addresses SET is_default=true WHERE id=target AND user_id=p_user; END IF;
 SELECT * INTO item FROM public.gp_customer_addresses WHERE id=target AND user_id=p_user;
 RETURN to_jsonb(item)-'user_id';
END; $$;
CREATE FUNCTION public.gp_set_shipper_availability(p_user uuid,p_store uuid,p_available boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.gp_shipper_availability%ROWTYPE;
BEGIN
 IF p_available IS NULL OR NOT EXISTS(SELECT 1 FROM public.users u JOIN public.roles r ON r.role_id=u.role_id JOIN public.store_members m ON m.user_id=u.user_id JOIN public.stores s ON s.store_id=m.store_id WHERE u.user_id=p_user AND u.status='active' AND r.is_shipper=true AND m.store_id=p_store AND m.status='active' AND s.status='active') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gp_shipper_availability(user_id,store_id,available) VALUES(p_user,p_store,p_available)
 ON CONFLICT(user_id,store_id) DO UPDATE SET available=excluded.available,updated_at=now() RETURNING * INTO item;
 RETURN to_jsonb(item)-'user_id';
END; $$;
CREATE FUNCTION public.gp_publish_delivery_position(p_user uuid,p_order uuid,p_lat double precision,p_lon double precision)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.deliveries%ROWTYPE;
BEGIN
 IF p_lat IS NULL OR p_lon IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lon NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Invalid location' USING ERRCODE='22023'; END IF;
 SELECT x.* INTO d FROM public.deliveries x JOIN public.orders o ON o.order_id=x.order_id AND o.store_id=x.store_id JOIN public.store_members m ON m.store_id=x.store_id AND m.user_id=p_user AND m.status='active' JOIN public.users u ON u.user_id=m.user_id AND u.status='active' JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper=true JOIN public.stores s ON s.store_id=x.store_id AND s.status='active' WHERE x.order_id=p_order AND x.employee_id=p_user AND x.status='delivering' AND o.status='delivering' FOR UPDATE OF x;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery unavailable' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.gp_delivery_positions AS pos(delivery_id,shipper_id,store_id,latitude,longitude) VALUES(d.delivery_id,p_user,d.store_id,p_lat,p_lon)
 ON CONFLICT(delivery_id) DO UPDATE SET shipper_id=excluded.shipper_id,store_id=excluded.store_id,latitude=excluded.latitude,longitude=excluded.longitude,recorded_at=now()
 WHERE pos.recorded_at<=now()-interval '5 seconds' OR pos.shipper_id IS DISTINCT FROM excluded.shipper_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Position update too frequent' USING ERRCODE='P0001'; END IF;
 RETURN jsonb_build_object('accepted',true);
END; $$;
CREATE FUNCTION public.gp_read_delivery_position(p_user uuid,p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('latitude',p.latitude,'longitude',p.longitude,'recorded_at',p.recorded_at)
 FROM public.orders o JOIN public.deliveries d ON d.order_id=o.order_id AND d.store_id=o.store_id
 JOIN public.gp_delivery_positions p ON p.delivery_id=d.delivery_id AND p.store_id=d.store_id AND p.shipper_id=d.employee_id
 JOIN public.users u ON u.user_id=o.user_id AND u.status='active' JOIN public.roles r ON r.role_id=u.role_id AND r.is_customer=true
 JOIN public.store_members m ON m.store_id=d.store_id AND m.user_id=d.employee_id AND m.status='active'
 JOIN public.users sh ON sh.user_id=d.employee_id AND sh.status='active' JOIN public.roles sr ON sr.role_id=sh.role_id AND sr.is_shipper=true
 JOIN public.stores st ON st.store_id=d.store_id AND st.status='active'
 WHERE o.order_id=p_order AND o.user_id=p_user AND o.status='delivering' AND d.status='delivering' AND p.recorded_at>now()-interval '2 minutes'
 ORDER BY p.recorded_at DESC LIMIT 1;
$$;
CREATE FUNCTION public.gp_consume_guest_quota(p_store uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.stores WHERE store_id=p_store AND status='active') THEN RETURN false; END IF;
 INSERT INTO public.gp_guest_quota AS q(store_id,hour_start,attempts) VALUES(p_store,date_trunc('hour',now()),1)
 ON CONFLICT(store_id) DO UPDATE SET attempts=CASE WHEN q.hour_start<excluded.hour_start THEN 1 ELSE least(q.attempts+1,1000000) END,hour_start=excluded.hour_start RETURNING attempts INTO n;
 RETURN n<=60;
END; $$;
REVOKE ALL ON FUNCTION public.gp_write_address(uuid,uuid,text,text,text,double precision,double precision,boolean),public.gp_set_shipper_availability(uuid,uuid,boolean),public.gp_publish_delivery_position(uuid,uuid,double precision,double precision),public.gp_read_delivery_position(uuid,uuid),public.gp_consume_guest_quota(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_write_address(uuid,uuid,text,text,text,double precision,double precision,boolean),public.gp_set_shipper_availability(uuid,uuid,boolean),public.gp_publish_delivery_position(uuid,uuid,double precision,double precision),public.gp_read_delivery_position(uuid,uuid),public.gp_consume_guest_quota(uuid) TO service_role;
-- Erase stored location after delivery stops or changes assignment. Latest coordinate only, no history.
CREATE FUNCTION public.gp_clear_delivery_position() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.store_id IS DISTINCT FROM OLD.store_id THEN
  DELETE FROM public.gp_delivery_positions WHERE delivery_id=NEW.delivery_id;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.gp_clear_delivery_position() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gp_clear_delivery_position AFTER UPDATE OF status,employee_id,store_id ON public.deliveries FOR EACH ROW EXECUTE FUNCTION public.gp_clear_delivery_position();
-- Revoke publication when the underlying FAQ changes or is withdrawn.
CREATE FUNCTION public.gp_reset_guest_visibility() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.question IS DISTINCT FROM OLD.question OR NEW.answer IS DISTINCT FROM OLD.answer OR NEW.audience IS DISTINCT FROM OLD.audience OR NEW.store_id IS DISTINCT FROM OLD.store_id OR NEW.enabled IS DISTINCT FROM OLD.enabled OR NEW.review_status IS DISTINCT FROM OLD.review_status OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN NEW.guest_visible=false; END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.gp_reset_guest_visibility() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gp_reset_guest_visibility BEFORE UPDATE ON public.ai_knowledge FOR EACH ROW EXECUTE FUNCTION public.gp_reset_guest_visibility();
COMMIT;
