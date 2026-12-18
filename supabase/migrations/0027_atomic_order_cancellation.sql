-- Manual review required. Cancel only orders with proven checkout reservations.
-- No historical data rewrites. All changes occur in one transaction.
BEGIN;
CREATE OR REPLACE FUNCTION public.gp_cancel_reserved_order(
  p_order uuid, p_store uuid, p_customer uuid, p_note text, p_staff boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
  o public.orders%ROWTYPE;
  line record;
  changed integer;
BEGIN
  IF p_order IS NULL OR p_store IS NULL OR p_staff IS NULL OR
     (NOT p_staff AND p_customer IS NULL) OR length(coalesce(p_note,''))>500 THEN
    RAISE EXCEPTION 'Invalid cancellation' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended(p_order::text,0));
  SELECT * INTO o FROM public.orders
   WHERE order_id=p_order AND store_id=p_store
     AND (p_staff OR user_id=p_customer) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF o.status='cancelled' THEN
    IF NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=o.order_id AND store_id=p_store AND status='cancelled')
       OR EXISTS(SELECT 1 FROM public.payments WHERE order_id=o.order_id AND (store_id IS DISTINCT FROM p_store OR status IS DISTINCT FROM 'cancelled')) THEN
      RETURN jsonb_build_object('error','conflict');
    END IF;
    RETURN jsonb_build_object('order_id',o.order_id,'status','cancelled','payment_status','cancelled','message','Cancellation Successful');
  END IF;
  IF o.status IS NULL OR (o.status NOT IN ('pending','confirmed') AND NOT (p_staff AND o.status='preparing')) THEN
    RETURN jsonb_build_object('error','invalid_transition');
  END IF;
  -- An assigned/in-flight shipment or settled payment requires a separate
  -- return/refund process. Never pretend that a refund or return took place.
  PERFORM 1 FROM public.payments WHERE order_id=o.order_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=o.order_id AND store_id=p_store)
     OR EXISTS(SELECT 1 FROM public.payments WHERE order_id=o.order_id AND store_id IS DISTINCT FROM p_store)
     OR EXISTS(SELECT 1 FROM public.deliveries WHERE order_id=o.order_id AND store_id=p_store)
     OR EXISTS(SELECT 1 FROM public.payments WHERE order_id=o.order_id AND store_id=p_store AND (status IS NULL OR status='paid')) THEN
    RETURN jsonb_build_object('error','conflict');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.checkout_requests WHERE order_id=o.order_id AND store_id=p_store AND user_id=o.user_id)
     OR NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=o.order_id AND store_id=p_store)
     OR EXISTS(SELECT 1 FROM public.order_items WHERE order_id=o.order_id AND (store_id IS DISTINCT FROM p_store OR batch_id IS NULL OR quantity IS NULL OR quantity<=0)) THEN
    RETURN jsonb_build_object('error','conflict');
  END IF;
  -- Group by batch, lock/update in deterministic order. Missing, duplicate
  -- inventory rows or insufficient reservations abort the entire transaction.
  FOR line IN SELECT batch_id,sum(quantity)::integer AS quantity
     FROM public.order_items WHERE order_id=o.order_id AND store_id=p_store
     GROUP BY batch_id ORDER BY batch_id
  LOOP
    PERFORM 1 FROM public.inventory WHERE batch_id=line.batch_id AND store_id=p_store FOR UPDATE;
    IF (SELECT count(*) FROM public.inventory WHERE batch_id=line.batch_id AND store_id=p_store)<>1 THEN
      RAISE EXCEPTION 'Reservation missing or ambiguous' USING ERRCODE='40001';
    END IF;
    UPDATE public.inventory
       SET quantity_available=coalesce(quantity_available,0)+line.quantity,
           quantity_reserved=quantity_reserved-line.quantity,last_updated=now()
     WHERE batch_id=line.batch_id AND store_id=p_store AND quantity_reserved>=line.quantity;
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed<>1 THEN
      RAISE EXCEPTION 'Reservation missing or ambiguous' USING ERRCODE='40001';
    END IF;
  END LOOP;
  UPDATE public.payments SET status='cancelled'
    WHERE order_id=o.order_id AND store_id=p_store AND status<>'paid';
  UPDATE public.orders SET status='cancelled',note=coalesce(nullif(btrim(p_note),''),note),updated_at=now()
    WHERE order_id=o.order_id AND store_id=p_store;
  RETURN jsonb_build_object('order_id',o.order_id,'status','cancelled','payment_status','cancelled','message','Cancellation Successful');
END $fn$;
REVOKE ALL ON FUNCTION public.gp_cancel_reserved_order(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_cancel_reserved_order(uuid,uuid,uuid,text,boolean) TO service_role;
COMMIT;
