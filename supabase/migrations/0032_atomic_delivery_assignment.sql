-- Refuse duplicate historical assignments during deployment. Reconcile them
-- separately on an authorized copy before retrying this migration.
CREATE UNIQUE INDEX gp_deliveries_one_per_order ON public.deliveries(store_id,order_id);
CREATE INDEX gp_deliveries_active_for_shipper ON public.deliveries(store_id,employee_id)
 WHERE status IN ('assigned','picked_up','delivering');

ALTER TABLE public.gp_shipper_availability ADD COLUMN assignment_revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION public.gp_enforce_delivery_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.order_id IS DISTINCT FROM NEW.order_id OR OLD.store_id IS DISTINCT FROM NEW.store_id THEN
   RAISE EXCEPTION 'Delivery order and store are immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.employee_id IS DISTINCT FROM NEW.employee_id THEN
   IF OLD.status='delivered' OR NEW.status='delivered' THEN
    RAISE EXCEPTION 'Completed delivery cannot be reassigned' USING ERRCODE='23514';
   END IF;
   NEW.gp_location_stopped_at := clock_timestamp();
  ELSIF OLD.status IN ('assigned','picked_up','delivering') THEN
   RETURN NEW;
  END IF;
 END IF;
 IF NEW.employee_id IS NULL OR NEW.status NOT IN ('assigned','picked_up','delivering') THEN RETURN NEW; END IF;

 -- Every entry point, including order-status transitions, reserves capacity
 -- on the same availability row. Updating its version fences old snapshots.
 UPDATE public.gp_shipper_availability a SET assignment_revision=a.assignment_revision+1
 WHERE a.store_id=NEW.store_id AND a.user_id=NEW.employee_id AND a.available;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipper is off duty' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.store_members m
 JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
 WHERE m.store_id=NEW.store_id AND m.user_id=NEW.employee_id AND m.status='active'
 FOR SHARE OF m,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipper membership is inactive' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.order_id=NEW.order_id AND o.store_id=NEW.store_id
   AND o.status IN ('preparing','delivering')) THEN
  RAISE EXCEPTION 'Order is not available for assignment' USING ERRCODE='23514';
 END IF;
 IF (SELECT count(*) FROM public.deliveries d JOIN public.orders o ON o.order_id=d.order_id AND o.store_id=d.store_id
     WHERE d.store_id=NEW.store_id AND d.employee_id=NEW.employee_id AND d.delivery_id IS DISTINCT FROM NEW.delivery_id
       AND d.status IN ('assigned','picked_up','delivering') AND o.status IN ('preparing','delivering')) >= 5 THEN
  RAISE EXCEPTION 'Shipper active delivery capacity reached' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;

CREATE TRIGGER gp_enforce_delivery_assignment BEFORE INSERT OR UPDATE OF employee_id,store_id,order_id,status
 ON public.deliveries FOR EACH ROW EXECUTE FUNCTION public.gp_enforce_delivery_assignment();

CREATE FUNCTION public.gp_assign_delivery(
 p_actor uuid,p_store uuid,p_order uuid,p_shipper uuid,p_expected_shipper uuid,p_status text,p_note text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE order_state text; assignment public.deliveries%ROWTYPE; next_status text;
BEGIN
 IF p_shipper IS NULL OR length(p_note)>500 OR
    (p_status IS NOT NULL AND p_status NOT IN ('assigned','picked_up','delivering','delivered')) THEN
  RAISE EXCEPTION 'Invalid assignment input' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND (r.is_manager IS TRUE OR r.is_employee IS TRUE) AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
 WHERE m.store_id=p_store AND m.user_id=p_actor AND m.status='active'
 FOR SHARE OF m,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active staff membership required' USING ERRCODE='42501'; END IF;
 SELECT status INTO order_state FROM public.orders WHERE store_id=p_store AND order_id=p_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 IF order_state NOT IN ('preparing','delivering') THEN
  RAISE EXCEPTION 'Order is not available for assignment' USING ERRCODE='23514';
 END IF;
 SELECT * INTO assignment FROM public.deliveries WHERE store_id=p_store AND order_id=p_order FOR UPDATE;
 IF NOT FOUND THEN
  IF p_expected_shipper IS NOT NULL OR coalesce(p_status,'assigned')<>'assigned' THEN
   RAISE EXCEPTION 'Assignment changed or invalid initial status' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.deliveries(store_id,order_id,employee_id,status,note)
   VALUES(p_store,p_order,p_shipper,'assigned',nullif(btrim(p_note),'')) RETURNING delivery_id INTO assignment.delivery_id;
  RETURN assignment.delivery_id;
 END IF;
 IF assignment.employee_id IS DISTINCT FROM p_shipper AND assignment.employee_id IS DISTINCT FROM p_expected_shipper THEN
  RAISE EXCEPTION 'Assignment changed; refresh and retry' USING ERRCODE='23514';
 END IF;
 next_status := coalesce(p_status,assignment.status);
 IF assignment.status='delivered' OR
    (next_status IS DISTINCT FROM assignment.status AND NOT (
     (assignment.status='assigned' AND next_status IN ('picked_up','delivering')) OR
     (assignment.status='picked_up' AND next_status IN ('delivering','delivered')) OR
     (assignment.status='delivering' AND next_status='delivered')
    )) OR (next_status='delivered' AND order_state<>'delivering') THEN
  RAISE EXCEPTION 'Invalid assignment transition' USING ERRCODE='23514';
 END IF;
 UPDATE public.deliveries SET employee_id=p_shipper,status=next_status,
  note=coalesce(nullif(btrim(p_note),''),note),
  pickup_time=CASE WHEN next_status IN ('picked_up','delivering') THEN coalesce(pickup_time,now()) ELSE pickup_time END,
  delivery_time=CASE WHEN next_status='delivered' THEN coalesce(delivery_time,now()) ELSE delivery_time END
 WHERE delivery_id=assignment.delivery_id;
 RETURN assignment.delivery_id;
END; $$;

CREATE FUNCTION public.gp_start_order_delivery(
 p_actor uuid,p_store uuid,p_order uuid,p_shipper uuid,p_note text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target public.orders%ROWTYPE; assignment public.deliveries%ROWTYPE;
  shipper uuid; line record; inventory_id_found uuid;
BEGIN
 IF length(p_note)>500 THEN RAISE EXCEPTION 'Invalid delivery note' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND (r.is_manager IS TRUE OR r.is_employee IS TRUE) AND r.is_admin IS NOT TRUE
 JOIN public.stores s ON s.store_id=m.store_id AND s.status='active'
 WHERE m.store_id=p_store AND m.user_id=p_actor AND m.status='active'
 FOR SHARE OF m,u,r,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active staff membership required' USING ERRCODE='42501'; END IF;
 SELECT * INTO target FROM public.orders WHERE store_id=p_store AND order_id=p_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='P0002'; END IF;
 IF target.status<>'preparing' THEN RAISE EXCEPTION 'Order is no longer preparing' USING ERRCODE='23514'; END IF;
 SELECT * INTO assignment FROM public.deliveries WHERE store_id=p_store AND order_id=p_order FOR UPDATE;
 shipper := coalesce(assignment.employee_id,p_shipper);
 IF shipper IS NULL OR
    (assignment.employee_id IS NOT NULL AND p_shipper IS NOT NULL AND assignment.employee_id<>p_shipper) OR
    (assignment.delivery_id IS NOT NULL AND assignment.status NOT IN ('assigned','picked_up')) THEN
  RAISE EXCEPTION 'Order needs a current assignment' USING ERRCODE='23514';
 END IF;
 PERFORM 1 FROM public.store_members m JOIN public.users u ON u.user_id=m.user_id AND u.status='active'
 JOIN public.roles r ON r.role_id=u.role_id AND r.is_shipper IS TRUE AND r.is_admin IS NOT TRUE
 WHERE m.store_id=p_store AND m.user_id=shipper AND m.status='active'
 FOR SHARE OF m,u,r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipper membership is inactive' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.checkout_requests WHERE order_id=p_order AND store_id=p_store AND user_id=target.user_id)
    OR NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id=p_order AND store_id=p_store)
    OR EXISTS (SELECT 1 FROM public.order_items WHERE order_id=p_order AND
      (store_id IS DISTINCT FROM p_store OR batch_id IS NULL OR quantity IS NULL OR quantity<=0)) THEN
  RAISE EXCEPTION 'Unproven inventory reservation' USING ERRCODE='23514';
 END IF;
 IF assignment.delivery_id IS NULL THEN
  INSERT INTO public.deliveries(store_id,order_id,employee_id,status,pickup_time,note)
   VALUES(p_store,p_order,shipper,'delivering',now(),nullif(btrim(p_note),''));
 ELSE
  UPDATE public.deliveries SET employee_id=shipper,status='delivering',
   pickup_time=coalesce(pickup_time,now()),note=coalesce(nullif(btrim(p_note),''),note)
  WHERE delivery_id=assignment.delivery_id;
 END IF;
 FOR line IN SELECT batch_id,sum(quantity)::integer AS quantity FROM public.order_items
     WHERE order_id=p_order AND store_id=p_store GROUP BY batch_id ORDER BY batch_id
 LOOP
  PERFORM 1 FROM public.inventory WHERE batch_id=line.batch_id AND store_id=p_store FOR UPDATE;
  IF (SELECT count(*) FROM public.inventory WHERE batch_id=line.batch_id AND store_id=p_store)<>1 THEN
   RAISE EXCEPTION 'Inventory reservation missing or ambiguous' USING ERRCODE='40001';
  END IF;
  UPDATE public.inventory SET quantity_reserved=quantity_reserved-line.quantity,last_updated=now()
    WHERE batch_id=line.batch_id AND store_id=p_store AND quantity_reserved>=line.quantity
    RETURNING inventory_id INTO inventory_id_found;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory reservation changed' USING ERRCODE='40001'; END IF;
  INSERT INTO public.inventory_transactions(batch_id,store_id,type,quantity,note)
    VALUES(line.batch_id,p_store,'stock_out',line.quantity,left('Order '||p_order::text||': delivery',255));
 END LOOP;
 UPDATE public.orders SET status='delivering',note=coalesce(nullif(btrim(p_note),''),note),updated_at=now()
 WHERE store_id=p_store AND order_id=p_order;
 RETURN p_order;
END; $$;

REVOKE ALL ON FUNCTION public.gp_enforce_delivery_assignment(),
 public.gp_assign_delivery(uuid,uuid,uuid,uuid,uuid,text,text),
 public.gp_start_order_delivery(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_assign_delivery(uuid,uuid,uuid,uuid,uuid,text,text),
 public.gp_start_order_delivery(uuid,uuid,uuid,uuid,text) TO service_role;
