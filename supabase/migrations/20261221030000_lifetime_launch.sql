BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE public.lifetime_launch_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL CHECK (sku IN ('engine_lifetime','foundry_lifetime')),
  stage integer NOT NULL CHECK (stage BETWEEN 0 AND 4),
  price_id text NOT NULL CHECK (price_id ~ '^price_[A-Za-z0-9]+$'),
  checkout_id text UNIQUE CHECK (checkout_id ~ '^cs_(live|test)_[A-Za-z0-9]+$'),
  deadline timestamptz NOT NULL DEFAULT clock_timestamp()+interval '3 minutes',
  paid_at timestamptz,
  CHECK (paid_at IS NULL OR checkout_id IS NOT NULL)
);
ALTER TABLE public.lifetime_launch_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lifetime_launch_slots FROM PUBLIC,anon,authenticated,service_role;

-- An unbound slot has never exposed a Checkout URL. A bound slot may outlive
-- its deadline: only verified Stripe expiry can release it, never local time.
CREATE FUNCTION public.lifetime_launch_status() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH totals AS (
    SELECT count(paid_at)::int sold,count(*)::int occupied
    FROM public.lifetime_launch_slots WHERE checkout_id IS NOT NULL OR deadline>clock_timestamp()
  ) SELECT jsonb_build_object('sold',sold,'occupied',occupied,
    'stage',CASE WHEN sold<50 THEN 0 WHEN sold<150 THEN 1 WHEN sold<500 THEN 2
      WHEN sold<1000 THEN 3 WHEN sold<2000 THEN 4 ELSE 5 END) FROM totals
$$;

CREATE FUNCTION public.reserve_lifetime_launch(p_sku text,p_stage integer,p_price text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s jsonb; slot uuid;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Invalid isolation'; END IF;
  PERFORM pg_advisory_xact_lock(20261221030000);
  DELETE FROM public.lifetime_launch_slots WHERE checkout_id IS NULL AND deadline<=clock_timestamp();
  s:=public.lifetime_launch_status();
  IF p_stage IS DISTINCT FROM (s->>'stage')::int OR p_stage NOT BETWEEN 0 AND 4 OR
     (s->>'occupied')::int >= (ARRAY[50,150,500,1000,2000])[p_stage+1] THEN RETURN NULL; END IF;
  INSERT INTO public.lifetime_launch_slots(sku,stage,price_id) VALUES(p_sku,p_stage,p_price) RETURNING id INTO slot;
  RETURN slot;
END $$;

CREATE FUNCTION public.bind_lifetime_launch(p_id uuid,p_checkout text,p_deadline timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(20261221030000);
  UPDATE public.lifetime_launch_slots SET checkout_id=p_checkout,deadline=p_deadline
    WHERE id=p_id AND checkout_id IS NULL AND deadline>clock_timestamp() AND p_checkout IS NOT NULL
      AND p_deadline BETWEEN clock_timestamp() AND clock_timestamp()+interval '1 hour';
  RETURN FOUND;
END $$;

CREATE FUNCTION public.due_lifetime_launch() RETURNS SETOF text
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT checkout_id FROM public.lifetime_launch_slots WHERE paid_at IS NULL AND checkout_id IS NOT NULL
    AND deadline<=clock_timestamp() ORDER BY deadline LIMIT 5
$$;

CREATE FUNCTION public.expire_lifetime_launch(p_checkout text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  DELETE FROM public.lifetime_launch_slots WHERE checkout_id=p_checkout AND paid_at IS NULL
$$;

-- Run the existing payment fences, entitlement and invitation outbox in this
-- transaction. A later refund never frees a sold slot or rewinds the stage.
CREATE FUNCTION public.settle_lifetime_launch(p_id uuid,p_stage integer,p_price text,p_sku text,p_email text,
  p_checkout_session_id text,p_payment_intent_id text,p_observed_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE public.lifetime_launch_slots SET paid_at=coalesce(paid_at,clock_timestamp())
    WHERE id=p_id AND stage=p_stage AND price_id=p_price AND sku=p_sku AND checkout_id=p_checkout_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unbound campaign checkout'; END IF;
  RETURN public.settle_direct_license(p_sku,p_email,p_checkout_session_id,NULL,p_payment_intent_id,NULL,NULL,NULL,p_observed_at);
END $$;

REVOKE ALL ON FUNCTION public.lifetime_launch_status(),public.reserve_lifetime_launch(text,integer,text),
  public.bind_lifetime_launch(uuid,text,timestamptz),public.due_lifetime_launch(),public.expire_lifetime_launch(text),
  public.settle_lifetime_launch(uuid,integer,text,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.lifetime_launch_status() TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reserve_lifetime_launch(text,integer,text),public.bind_lifetime_launch(uuid,text,timestamptz),
  public.due_lifetime_launch(),public.expire_lifetime_launch(text),
  public.settle_lifetime_launch(uuid,integer,text,text,text,text,text,timestamptz) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;