-- MANUAL REVIEW REQUIRED: adds provider payment attempts, signed-notification
-- settlement and a durable refund queue. No existing order/payment is rewritten.
BEGIN;

CREATE TABLE public.gp_payment_attempts (
  attempt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(order_id),
  user_id uuid NOT NULL REFERENCES public.users(user_id),
  store_id uuid NOT NULL REFERENCES public.stores(store_id),
  provider text NOT NULL CHECK(provider IN ('momo','vnpay')),
  merchant_reference text NOT NULL UNIQUE CHECK(merchant_reference ~ '^G[A-Za-z0-9_-]{44}$'),
  request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  amount numeric(10,2) NOT NULL CHECK(amount > 0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','failed','expired','refund_required')),
  provider_transaction_id text,
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '15 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(store_id,user_id,request_key)
);
CREATE UNIQUE INDEX gp_payment_one_pending_attempt_per_order
  ON public.gp_payment_attempts(store_id,order_id) WHERE status='pending';
CREATE UNIQUE INDEX gp_payment_provider_transaction_unique
  ON public.gp_payment_attempts(provider,provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;

CREATE TABLE public.gp_payment_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.gp_payment_attempts(attempt_id),
  provider_event_key text NOT NULL CHECK(length(provider_event_key) BETWEEN 1 AND 160),
  success boolean NOT NULL,
  provider_transaction_id text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(attempt_id,provider_event_key)
);
CREATE TABLE public.gp_payment_refunds (
  refund_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL UNIQUE REFERENCES public.gp_payment_attempts(attempt_id),
  order_id uuid NOT NULL REFERENCES public.orders(order_id),
  store_id uuid NOT NULL REFERENCES public.stores(store_id),
  provider text NOT NULL CHECK(provider IN ('momo','vnpay')),
  provider_transaction_id text NOT NULL,
  amount numeric(10,2) NOT NULL CHECK(amount > 0),
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 240),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','refunded','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gp_payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_payment_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gp_payment_attempts,public.gp_payment_events,public.gp_payment_refunds FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gp_payment_attempts,public.gp_payment_events,public.gp_payment_refunds TO service_role;

CREATE OR REPLACE FUNCTION public.gp_begin_online_payment(p_order uuid,p_user uuid,p_store uuid,p_provider text,p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o public.orders%ROWTYPE; p public.payments%ROWTYPE; a public.gp_payment_attempts%ROWTYPE;
  reference text; store_token text; attempt_token text;
BEGIN
 IF p_order IS NULL OR p_user IS NULL OR p_store IS NULL OR p_provider IS NULL OR p_provider NOT IN ('momo','vnpay')
    OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9._:-]{8,128}$' THEN
  RAISE EXCEPTION 'Invalid payment request' USING ERRCODE='22023';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_store::text||':'||p_order::text,0));
 SELECT * INTO a FROM public.gp_payment_attempts WHERE store_id=p_store AND user_id=p_user AND request_key=p_request_key FOR UPDATE;
 IF FOUND THEN
  IF a.order_id<>p_order OR a.provider<>p_provider THEN RAISE EXCEPTION 'Payment request key conflict' USING ERRCODE='40001'; END IF;
  RETURN jsonb_build_object('reference',a.merchant_reference,'amount',a.amount,'provider',a.provider,'status',a.status,'expires_at',a.expires_at,'replayed',true);
 END IF;
 SELECT * INTO o FROM public.orders WHERE order_id=p_order AND user_id=p_user AND store_id=p_store FOR UPDATE;
 IF NOT FOUND OR o.status NOT IN ('pending','confirmed') THEN RAISE EXCEPTION 'Order unavailable for payment' USING ERRCODE='P0002'; END IF;
 SELECT * INTO p FROM public.payments WHERE order_id=p_order AND store_id=p_store FOR UPDATE;
 IF NOT FOUND OR p.status NOT IN ('pending','failed') OR p.amount<>o.total_amount THEN RAISE EXCEPTION 'Payment unavailable or amount mismatch' USING ERRCODE='40001'; END IF;
 UPDATE public.gp_payment_attempts SET status='expired',updated_at=now()
  WHERE order_id=p_order AND store_id=p_store AND status='pending' AND expires_at<=now();
 IF FOUND THEN UPDATE public.payments SET status='failed',payment_date=NULL WHERE payment_id=p.payment_id AND status='pending'; END IF;
 IF o.total_amount<>trunc(o.total_amount) THEN RAISE EXCEPTION 'Online payment requires an integer VND amount' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.gp_payment_attempts WHERE order_id=p_order AND store_id=p_store AND status='pending' FOR UPDATE;
 IF FOUND THEN
  IF a.provider<>p_provider THEN RAISE EXCEPTION 'Another provider payment is already pending' USING ERRCODE='40001'; END IF;
  UPDATE public.payments SET method=p_provider,status='pending',transaction_id=a.merchant_reference,payment_date=NULL WHERE payment_id=p.payment_id;
  RETURN jsonb_build_object('reference',a.merchant_reference,'amount',a.amount,'provider',a.provider,'status',a.status,'expires_at',a.expires_at,'replayed',true);
 END IF;
 store_token:=pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.uuid_send(p_store),'base64'),'+/','-_'),'=');
 attempt_token:=pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.uuid_send(gen_random_uuid()),'base64'),'+/','-_'),'=');
 reference:='G'||store_token||attempt_token;
 INSERT INTO public.gp_payment_attempts(order_id,user_id,store_id,provider,merchant_reference,request_key,amount)
  VALUES(p_order,p_user,p_store,p_provider,reference,p_request_key,o.total_amount) RETURNING * INTO a;
 UPDATE public.payments SET method=p_provider,status='pending',transaction_id=reference,payment_date=NULL WHERE payment_id=p.payment_id;
 RETURN jsonb_build_object('reference',a.merchant_reference,'amount',a.amount,'provider',a.provider,'status',a.status,'expires_at',a.expires_at,'replayed',false);
END $fn$;

CREATE OR REPLACE FUNCTION public.gp_lookup_payment_attempt(p_reference text,p_provider text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE a public.gp_payment_attempts%ROWTYPE;
BEGIN
 IF p_reference IS NULL OR p_provider IS NULL OR p_reference !~ '^G[A-Za-z0-9_-]{44}$' OR p_provider NOT IN ('momo','vnpay') THEN
  RAISE EXCEPTION 'Invalid payment reference' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.gp_payment_attempts WHERE merchant_reference=p_reference AND provider=p_provider;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('reference',a.merchant_reference,'provider',a.provider,'amount',a.amount,'status',a.status,'store_id',a.store_id,'order_id',a.order_id,'user_id',a.user_id);
END $fn$;

CREATE OR REPLACE FUNCTION public.gp_apply_payment_notification(p_provider text,p_reference text,p_transaction text,p_amount numeric,p_success boolean,p_event_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE a public.gp_payment_attempts%ROWTYPE; o public.orders%ROWTYPE; p public.payments%ROWTYPE;
  old_event public.gp_payment_events%ROWTYPE; final_status text; late_or_cancelled boolean; payment_attempt_matches boolean;
BEGIN
 IF p_provider IS NULL OR p_provider NOT IN ('momo','vnpay') OR p_reference IS NULL OR p_reference !~ '^G[A-Za-z0-9_-]{44}$'
    OR p_success IS TRUE AND (p_transaction IS NULL OR length(p_transaction) NOT BETWEEN 1 AND 160)
    OR p_transaction IS NOT NULL AND length(p_transaction) NOT BETWEEN 1 AND 160
    OR p_amount IS NULL OR p_amount<=0 OR p_success IS NULL OR p_event_key IS NULL OR length(p_event_key) NOT BETWEEN 1 AND 160 THEN
  RAISE EXCEPTION 'Invalid payment notification' USING ERRCODE='22023';
 END IF;
 SELECT * INTO a FROM public.gp_payment_attempts WHERE merchant_reference=p_reference AND provider=p_provider FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found' USING ERRCODE='P0002'; END IF;
 IF a.amount<>p_amount THEN RAISE EXCEPTION 'Payment amount mismatch' USING ERRCODE='40001'; END IF;
 SELECT * INTO old_event FROM public.gp_payment_events WHERE attempt_id=a.attempt_id AND provider_event_key=p_event_key;
 IF FOUND THEN
  IF old_event.success<>p_success OR coalesce(old_event.provider_transaction_id,'')<>coalesce(p_transaction,'') THEN RAISE EXCEPTION 'Provider event key conflict' USING ERRCODE='40001'; END IF;
  RETURN jsonb_build_object('status',a.status,'expires_at',a.expires_at,'replayed',true);
 END IF;
 SELECT * INTO o FROM public.orders WHERE order_id=a.order_id AND store_id=a.store_id AND user_id=a.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment order provenance missing' USING ERRCODE='40001'; END IF;
 SELECT * INTO p FROM public.payments WHERE order_id=a.order_id AND store_id=a.store_id FOR UPDATE;
 IF NOT FOUND OR p.amount<>a.amount THEN RAISE EXCEPTION 'Payment record mismatch' USING ERRCODE='40001'; END IF;
 payment_attempt_matches:=p.transaction_id=a.merchant_reference OR (a.provider_transaction_id IS NOT NULL AND p.transaction_id=a.provider_transaction_id);
 INSERT INTO public.gp_payment_events(attempt_id,provider_event_key,success,provider_transaction_id)
  VALUES(a.attempt_id,p_event_key,p_success,p_transaction);
 IF p_success THEN
  late_or_cancelled:=o.status='cancelled' OR a.status IN ('failed','expired') OR (a.status='pending' AND a.expires_at<=now()) OR EXISTS(
    SELECT 1 FROM public.payments pp WHERE pp.order_id=a.order_id AND pp.store_id=a.store_id AND pp.status='paid'
      AND pp.transaction_id IS DISTINCT FROM p_transaction);
  final_status:=CASE WHEN late_or_cancelled THEN 'refund_required' ELSE 'paid' END;
  UPDATE public.gp_payment_attempts SET status=final_status,provider_transaction_id=p_transaction,updated_at=now() WHERE attempt_id=a.attempt_id;
  IF payment_attempt_matches THEN
   UPDATE public.payments SET method=p_provider,status='paid',transaction_id=p_transaction,payment_date=coalesce(payment_date,now()) WHERE payment_id=p.payment_id;
  END IF;
  IF final_status='refund_required' THEN
   INSERT INTO public.gp_payment_refunds(attempt_id,order_id,store_id,provider,provider_transaction_id,amount,reason)
    VALUES(a.attempt_id,a.order_id,a.store_id,a.provider,p_transaction,a.amount,
      CASE WHEN o.status='cancelled' THEN 'Payment confirmed after order cancellation' ELSE 'Late payment requires reconciliation' END)
    ON CONFLICT(attempt_id) DO NOTHING;
  END IF;
 ELSE
  UPDATE public.gp_payment_attempts SET status='failed',provider_transaction_id=p_transaction,updated_at=now()
   WHERE attempt_id=a.attempt_id AND status='pending';
  IF p.transaction_id=a.merchant_reference AND p.status<>'paid' THEN
   UPDATE public.payments SET status='failed',transaction_id=p_transaction,payment_date=NULL WHERE payment_id=p.payment_id;
  END IF;
  final_status:=coalesce((SELECT status FROM public.gp_payment_attempts WHERE attempt_id=a.attempt_id),'failed');
 END IF;
 RETURN jsonb_build_object('status',final_status,'replayed',false,'refund_required',final_status='refund_required');
END $fn$;

REVOKE ALL ON FUNCTION public.gp_begin_online_payment(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gp_lookup_payment_attempt(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gp_apply_payment_notification(text,text,text,numeric,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_begin_online_payment(uuid,uuid,uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.gp_lookup_payment_attempt(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.gp_apply_payment_notification(text,text,text,numeric,boolean,text) TO service_role;
DO $grant_gateway$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='greenplus_canonical_write') THEN
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.gp_lookup_payment_attempt(text,text) TO greenplus_canonical_write';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.gp_apply_payment_notification(text,text,text,numeric,boolean,text) TO greenplus_canonical_write';
 END IF;
END $grant_gateway$;
COMMIT;
NOTIFY pgrst, 'reload schema';
