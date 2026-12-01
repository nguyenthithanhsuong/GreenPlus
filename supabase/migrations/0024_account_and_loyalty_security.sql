-- MANUAL REVIEW REQUIRED: deploy before applications; existing sessions must sign in again.
BEGIN;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS loyalty_points bigint NOT NULL DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS self_locked boolean NOT NULL DEFAULT false;
ALTER TABLE public.users ADD COLUMN google_subject text UNIQUE;
ALTER TABLE public.users ADD COLUMN mfa_secret text;
ALTER TABLE public.users ADD COLUMN mfa_last_step bigint NOT NULL DEFAULT -1;
CREATE TABLE public.gp_login_limits (
 key text PRIMARY KEY, window_start timestamptz NOT NULL, attempts integer NOT NULL CHECK (attempts > 0)
);
CREATE TABLE public.gp_sessions (
 id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
 portal text NOT NULL CHECK(portal IN ('admin','client','shipper')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 revoked_at timestamptz, device_label text NOT NULL DEFAULT 'Browser'
);
CREATE INDEX gp_sessions_user_idx ON public.gp_sessions(user_id,expires_at);
CREATE TABLE public.gp_loyalty_ledger (
 order_id uuid PRIMARY KEY REFERENCES public.orders(order_id),
 user_id uuid NOT NULL REFERENCES public.users(user_id), store_id uuid NOT NULL REFERENCES public.stores(store_id),
 points bigint NOT NULL CHECK(points >= 0), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gp_login_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gp_loyalty_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gp_login_limits,public.gp_sessions,public.gp_loyalty_ledger FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gp_login_limits,public.gp_sessions,public.gp_loyalty_ledger TO service_role;
CREATE OR REPLACE FUNCTION public.gp_login_limit(p_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
 IF p_key !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid key'; END IF;
 INSERT INTO public.gp_login_limits AS l(key,window_start,attempts) VALUES(p_key,now(),1)
 ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN l.window_start < now()-interval '15 minutes' THEN 1 ELSE least(l.attempts+1,1000000) END,
 window_start=CASE WHEN l.window_start < now()-interval '15 minutes' THEN now() ELSE l.window_start END
 RETURNING attempts INTO n;
 RETURN n <= 10;
END; $$;
REVOKE ALL ON FUNCTION public.gp_login_limit(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_login_limit(text) TO service_role;
CREATE OR REPLACE FUNCTION public.gp_revoke_changed_account() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF OLD.password IS DISTINCT FROM NEW.password OR OLD.email IS DISTINCT FROM NEW.email OR OLD.role_id IS DISTINCT FROM NEW.role_id OR OLD.status IS DISTINCT FROM NEW.status OR OLD.google_subject IS DISTINCT FROM NEW.google_subject OR OLD.mfa_secret IS DISTINCT FROM NEW.mfa_secret THEN
 UPDATE public.gp_sessions SET revoked_at=now() WHERE user_id=NEW.user_id AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.gp_revoke_changed_account() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gp_revoke_changed_account AFTER UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.gp_revoke_changed_account();
CREATE OR REPLACE FUNCTION public.gp_award_loyalty(p_order uuid,p_user uuid,p_store uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_amount numeric; v_points bigint; v_added bigint; v_total bigint;
BEGIN
 SELECT total_amount INTO v_amount FROM public.orders WHERE order_id=p_order AND user_id=p_user AND store_id=p_store AND status='completed' FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.payments WHERE order_id=p_order AND store_id=p_store AND status='paid')
 OR NOT EXISTS(SELECT 1 FROM public.deliveries WHERE order_id=p_order AND store_id=p_store AND status='delivered') THEN
 RAISE EXCEPTION 'Order not eligible' USING ERRCODE='P0001'; END IF;
 v_points := greatest(0,floor(v_amount/10000))::bigint;
 INSERT INTO public.gp_loyalty_ledger(order_id,user_id,store_id,points) VALUES(p_order,p_user,p_store,v_points)
 ON CONFLICT(order_id) DO NOTHING RETURNING points INTO v_added;
 UPDATE public.users SET loyalty_points=loyalty_points+coalesce(v_added,0) WHERE user_id=p_user RETURNING loyalty_points INTO v_total;
 RETURN jsonb_build_object('order_id',p_order,'user_id',p_user,'earned_points',coalesce(v_added,0),'total_points',v_total,'message','Loyalty processed');
END; $$;
REVOKE ALL ON FUNCTION public.gp_award_loyalty(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_award_loyalty(uuid,uuid,uuid) TO service_role;
CREATE UNIQUE INDEX gp_users_email_lower_unique ON public.users(lower(email));
UPDATE public.users SET email=lower(email) WHERE email<>lower(email);
CREATE TABLE public.gp_auth_challenges (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK(purpose IN ('google','reset')), portal text NOT NULL CHECK(portal IN ('admin','client','shipper')),
 expected_email text NOT NULL, expected_subject text, expires_at timestamptz NOT NULL
);
ALTER TABLE public.gp_auth_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gp_auth_challenges FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,DELETE ON public.gp_auth_challenges TO service_role;
CREATE OR REPLACE FUNCTION public.gp_use_totp(p_user uuid,p_secret text,p_step bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE public.users SET mfa_last_step=p_step WHERE user_id=p_user AND mfa_secret=p_secret AND mfa_last_step<p_step AND status='active';
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.gp_use_totp(uuid,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_use_totp(uuid,text,bigint) TO service_role;
CREATE OR REPLACE FUNCTION public.gp_reset_password(p_hash text,p_portal text,p_password text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.gp_auth_challenges%ROWTYPE;
BEGIN
 DELETE FROM public.gp_auth_challenges WHERE token_hash=p_hash AND purpose='reset' AND portal=p_portal AND expires_at>now() RETURNING * INTO c;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.users SET password=p_password WHERE user_id=c.user_id AND lower(email)=c.expected_email AND status='active';
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM public.gp_auth_challenges WHERE user_id=c.user_id AND purpose='reset';
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gp_reset_password(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gp_reset_password(text,text,text) TO service_role;
COMMIT;
