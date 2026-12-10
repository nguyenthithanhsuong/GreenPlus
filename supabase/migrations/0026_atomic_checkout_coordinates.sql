-- Manual review: new RPC wraps existing checkout in the SAME PostgreSQL transaction.
BEGIN;
CREATE OR REPLACE FUNCTION public.checkout_cart_with_coordinates(
    p_user_id uuid, p_store_id uuid, p_idempotency_key text,
    p_delivery_address text, p_delivery_fee numeric, p_note text,
    p_payment_method text, p_delivery_latitude numeric, p_delivery_longitude numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
    v_result jsonb;
    v_order_id uuid;
    v_lat numeric(10,7);
    v_lon numeric(10,7);
BEGIN
    IF p_delivery_latitude IS NULL OR p_delivery_longitude IS NULL OR
       NOT (p_delivery_latitude BETWEEN -90 AND 90) OR
       NOT (p_delivery_longitude BETWEEN -180 AND 180) THEN
      RAISE EXCEPTION 'invalid delivery coordinates' USING ERRCODE = '22023';
    END IF;
    v_lat := p_delivery_latitude;
    v_lon := p_delivery_longitude;
    IF p_payment_method IS DISTINCT FROM 'cod' THEN
      RAISE EXCEPTION 'payment method not available' USING ERRCODE = '22023';
    END IF;
    -- The legacy RPC holds its per-user/store advisory xact lock until this
    -- outer RPC commits. Any failure below rolls back inventory, cart, order,
    -- payment and idempotency records together. No second HTTP mutation.
    v_result := public.checkout_cart(p_user_id,p_store_id,p_idempotency_key,
        p_delivery_address,p_delivery_fee,p_note,p_payment_method);
    v_order_id := (v_result->>'order_id')::uuid;
    UPDATE public.orders o SET delivery_latitude=v_lat, delivery_longitude=v_lon
      WHERE o.order_id=v_order_id AND o.user_id=p_user_id AND o.store_id=p_store_id
        AND ((o.delivery_latitude IS NULL AND o.delivery_longitude IS NULL)
          OR (o.delivery_latitude=v_lat AND o.delivery_longitude=v_lon));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'checkout coordinates conflict or order not found' USING ERRCODE = '22023';
    END IF;
    RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.checkout_cart_with_coordinates(uuid,uuid,text,text,numeric,text,text,numeric,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_cart_with_coordinates(uuid,uuid,text,text,numeric,text,text,numeric,numeric) TO service_role;
COMMIT;
