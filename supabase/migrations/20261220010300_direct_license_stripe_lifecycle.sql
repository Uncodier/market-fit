BEGIN;
SET LOCAL lock_timeout='5s';

-- Every provider observation takes the same ordered set of external-identity
-- locks BEFORE reading rows/fences. Even an early reversal of an unknown PI
-- serializes with the first successful payment and cannot be lost.
CREATE FUNCTION public.direct_license_lock_ids(p_ids text[]) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE k bigint;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Provider observations require read committed'; END IF;
  FOR k IN SELECT DISTINCT hashtextextended('direct-license:'||id,0) FROM unnest(p_ids) id
    WHERE id IS NOT NULL ORDER BY 1 LOOP PERFORM pg_advisory_xact_lock(k); END LOOP;
END;
$$;

CREATE FUNCTION public.settle_direct_license(p_sku text,p_email text,p_checkout_session_id text,p_subscription_id text,
  p_payment_intent_id text,p_period_start timestamptz,p_period_end timestamptz,p_invoice_id text,p_observed_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE; pay public.stripe_direct_license_payments%ROWTYPE;
  b public.billing%ROWTYPE; t timestamptz; email text:=lower(btrim(p_email));
BEGIN
  IF p_sku IS NULL OR p_sku NOT IN ('engine_lifetime','foundry_lifetime','credits_monthly') OR
    p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' OR
    p_checkout_session_id !~ '^cs_(live_|test_)?[A-Za-z0-9]+$' OR
    p_observed_at IS NULL OR NOT isfinite(p_observed_at) OR p_observed_at>clock_timestamp()+interval '1 minute' THEN
    RAISE EXCEPTION 'Invalid verified purchase identity'; END IF;
  IF p_sku='credits_monthly' THEN
    IF p_subscription_id IS NULL OR p_subscription_id !~ '^sub_[A-Za-z0-9]+$' OR p_invoice_id IS NULL OR
      p_invoice_id !~ '^in_[A-Za-z0-9]+$' OR p_period_start IS NULL OR p_period_end IS NULL OR
      NOT isfinite(p_period_start) OR NOT isfinite(p_period_end) OR p_period_end<=p_period_start OR
      p_period_end>p_period_start+interval '32 days' THEN RAISE EXCEPTION 'Invalid verified service period'; END IF;
  ELSIF p_subscription_id IS NOT NULL OR p_period_start IS NOT NULL OR p_period_end IS NOT NULL OR p_invoice_id IS NOT NULL THEN
    RAISE EXCEPTION 'Lifetime purchase cannot include subscription coverage'; END IF;

  PERFORM public.direct_license_lock_ids(ARRAY[p_checkout_session_id,p_subscription_id,p_payment_intent_id,p_invoice_id]);
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE checkout_session_id=p_checkout_session_id OR subscription_id=p_subscription_id FOR UPDATE;
  IF FOUND AND (l.sku<>p_sku OR (email IS NOT NULL AND email<>l.purchaser_email) OR
    (p_checkout_session_id IS NOT NULL AND l.checkout_session_id<>p_checkout_session_id) OR
    l.subscription_id IS DISTINCT FROM p_subscription_id OR (p_sku<>'credits_monthly' AND l.payment_intent_id<>p_payment_intent_id)) THEN
    RAISE EXCEPTION 'Purchase binding mismatch'; END IF;
  IF EXISTS(SELECT FROM public.stripe_direct_license_fences f WHERE f.stripe_id IN
    (coalesce(p_checkout_session_id,l.checkout_session_id),p_subscription_id,p_payment_intent_id) AND (f.terminal OR f.observed_at>=p_observed_at)) OR
    l.status='revoked' OR (l.status='suspended' AND l.observed_at>=p_observed_at) THEN RETURN NULL; END IF;
  t:=clock_timestamp();
  -- Stripe may finalize the next invoice in advance. Do not activate it here;
  -- retry once its paid window is current rather than accepting future access.
  IF p_period_start>t THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Verified period has not started'; END IF;
  IF p_period_end<=t OR l.current_period_start>p_period_start THEN RETURN NULL; END IF;
  IF l.current_period_start<p_period_start AND p_period_start<l.current_period_end THEN RAISE EXCEPTION 'Overlapping verified periods'; END IF;
  IF l.id IS NULL THEN
    INSERT INTO public.stripe_direct_licenses(sku,purchaser_email,checkout_session_id,subscription_id,payment_intent_id,
      current_period_start,current_period_end,observed_at) VALUES(p_sku,email,p_checkout_session_id,p_subscription_id,p_payment_intent_id,
      p_period_start,p_period_end,p_observed_at) RETURNING * INTO l;
  END IF;
  INSERT INTO public.stripe_direct_license_payments(license_id,payment_intent_id,invoice_id,period_start,period_end)
    VALUES(l.id,p_payment_intent_id,p_invoice_id,p_period_start,p_period_end) ON CONFLICT(payment_intent_id) DO NOTHING;
  SELECT * INTO STRICT pay FROM public.stripe_direct_license_payments WHERE payment_intent_id=p_payment_intent_id;
  IF ROW(pay.license_id,pay.invoice_id,pay.period_start,pay.period_end) IS DISTINCT FROM
    ROW(l.id,p_invoice_id,p_period_start,p_period_end) THEN RAISE EXCEPTION 'Payment evidence mismatch'; END IF;
  UPDATE public.stripe_direct_licenses SET payment_intent_id=p_payment_intent_id,current_period_start=p_period_start,
    current_period_end=p_period_end,status='active',observed_at=greatest(observed_at,p_observed_at) WHERE id=l.id;

  IF l.site_id IS NOT NULL THEN
    SELECT * INTO b FROM public.billing WHERE site_id=l.site_id FOR UPDATE;
    PERFORM public.lock_site_license(l.site_id);
    -- Paid money is recorded even when an expired site has since obtained a
    -- different entitlement. Never clear or replace that entitlement on replay.
    IF b.status='active' AND EXISTS(SELECT FROM public.sites WHERE id=l.site_id AND archived_at IS NULL) AND
      (b.direct_license_id=l.id OR (b.direct_license_id IS NULL AND b.plan IN ('commission','toolbox','free')
        AND (b.stripe_customer_id IS NULL OR EXISTS(SELECT FROM public.direct_license_checkout_guards
          WHERE site_id=l.site_id AND blocked_until<=clock_timestamp())) AND b.stripe_subscription_id IS NULL AND b.paid_subscription_invoice_id IS NULL
        AND b.addons_count=0 AND public.effective_site_plan(l.site_id)='commission'
        AND NOT EXISTS(SELECT FROM public.partner_licenses WHERE site_id=l.site_id)
        AND NOT EXISTS(SELECT FROM public.site_subscription_checkout_leases WHERE site_id=l.site_id AND lease_until>clock_timestamp()))) THEN
      PERFORM public.direct_license_credit_transition(l.site_id,l.id,true);
    END IF;
  END IF;
  RETURN l.id;
END;
$$;

CREATE FUNCTION public.suspend_direct_license(p_subscription_id text,p_observed_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE;
BEGIN
  IF p_subscription_id IS NULL OR p_subscription_id !~ '^sub_[A-Za-z0-9]+$' OR p_observed_at IS NULL
    OR NOT isfinite(p_observed_at) OR p_observed_at>clock_timestamp()+interval '1 minute' THEN RAISE EXCEPTION 'Invalid subscription hold'; END IF;
  PERFORM public.direct_license_lock_ids(ARRAY[p_subscription_id]);
  INSERT INTO public.stripe_direct_license_fences VALUES(p_subscription_id,false,p_observed_at)
    ON CONFLICT(stripe_id) DO UPDATE SET observed_at=greatest(stripe_direct_license_fences.observed_at,excluded.observed_at);
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE subscription_id=p_subscription_id FOR UPDATE;
  IF FOUND AND l.status<>'revoked' AND l.observed_at<=p_observed_at THEN
    PERFORM public.direct_license_release_locked(l.id);
    UPDATE public.stripe_direct_licenses SET status='suspended',observed_at=p_observed_at WHERE id=l.id;
  END IF;
END;
$$;

CREATE FUNCTION public.revoke_direct_license(p_checkout_session_id text,p_subscription_id text,p_payment_intent_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE; key text;
BEGIN
  IF num_nonnulls(p_checkout_session_id,p_subscription_id,p_payment_intent_id)<>1 OR
    p_checkout_session_id !~ '^cs_(test_|live_)?[A-Za-z0-9]+$' OR p_subscription_id !~ '^sub_[A-Za-z0-9]+$' OR
    p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'Expected one verified reversal identity'; END IF;
  key:=coalesce(p_checkout_session_id,p_subscription_id,p_payment_intent_id);
  PERFORM public.direct_license_lock_ids(ARRAY[key]);
  INSERT INTO public.stripe_direct_license_fences VALUES(key,true,clock_timestamp()) ON CONFLICT(stripe_id)
    DO UPDATE SET terminal=true;
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE checkout_session_id=p_checkout_session_id OR
    subscription_id=p_subscription_id OR id=(SELECT license_id FROM public.stripe_direct_license_payments
      WHERE payment_intent_id=p_payment_intent_id) FOR UPDATE;
  IF FOUND AND l.status<>'revoked' AND (p_payment_intent_id IS NULL OR l.payment_intent_id=p_payment_intent_id) THEN
    PERFORM public.direct_license_release_locked(l.id);
    UPDATE public.stripe_direct_licenses SET status=CASE WHEN l.subscription_id IS NOT NULL AND p_payment_intent_id IS NOT NULL
      THEN 'suspended' ELSE 'revoked' END WHERE id=l.id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.direct_license_lock_ids(text[]),
  public.settle_direct_license(text,text,text,text,text,timestamptz,timestamptz,text,timestamptz),
  public.revoke_direct_license(text,text,text),public.suspend_direct_license(text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.settle_direct_license(text,text,text,text,text,timestamptz,timestamptz,text,timestamptz),
  public.revoke_direct_license(text,text,text),public.suspend_direct_license(text,timestamptz) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;