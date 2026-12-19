BEGIN;
SET LOCAL lock_timeout='5s';

-- The billing tuple is the spending mutex. Never lock a license row from a
-- debit/worker: lifecycle writers already lock license -> billing -> site.
CREATE FUNCTION public.direct_license_credit_transition(p_site uuid,p_license uuid,p_attach boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE b public.billing%ROWTYPE; l public.stripe_direct_licenses%ROWTYPE; after_row public.billing%ROWTYPE;
  t timestamptz:=clock_timestamp(); m timestamptz; w timestamptz; ends timestamptz;
  quota numeric; used numeric; target text; is_same boolean;
BEGIN
  SELECT * INTO STRICT b FROM public.billing WHERE site_id=p_site FOR UPDATE;
  SELECT * INTO STRICT l FROM public.stripe_direct_licenses WHERE id=p_license;
  PERFORM public.lock_site_license(p_site);
  t:=clock_timestamp(); m:=date_trunc('month',t AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  w:=m; ends:=(m AT TIME ZONE 'UTC'+interval '1 month') AT TIME ZONE 'UTC';
  IF p_attach THEN
    IF l.site_id IS DISTINCT FROM p_site OR l.status<>'active' OR l.current_period_end<=t OR l.current_period_start>t
      OR b.status IS DISTINCT FROM 'active' OR b.stripe_subscription_id IS NOT NULL OR b.paid_subscription_invoice_id IS NOT NULL
      OR NOT EXISTS (SELECT FROM public.sites WHERE id=p_site AND archived_at IS NULL)
      OR (b.direct_license_id IS DISTINCT FROM p_license AND (b.direct_license_id IS NOT NULL OR
        b.plan NOT IN ('commission','free','toolbox') OR (public.effective_site_plan(p_site)<>'commission' AND NOT EXISTS(
          SELECT FROM public.site_startup_trials s WHERE s.site_id=p_site AND s.converted_at IS NULL
            AND s.started_at=b.trial_started_at AND s.ends_at=b.trial_ends_at AND t>=s.started_at AND t<s.ends_at)) OR
        b.addons_count<>0 OR EXISTS(SELECT FROM public.partner_licenses WHERE site_id=p_site) OR
        EXISTS(SELECT FROM public.site_subscription_checkout_leases WHERE site_id=p_site AND lease_until>t))) THEN
      RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='DIRECT_LICENSE_SITE_CONFLICT';
    END IF;
    target:=l.plan_id; w:=coalesce(l.current_period_start,m); ends:=coalesce(l.current_period_end,ends);
    IF b.direct_license_id=p_license AND b.plan=target AND b.plan_credit_period_end=ends
      AND b.plan_credit_source='direct_license' THEN RETURN; END IF;
    -- A license can spend at most one window's allowance across all sites.
    -- Also respect usage already incurred by the destination's current window.
    used:=greatest(CASE WHEN l.saved_window=w THEN l.saved_plan_used ELSE 0 END,
      CASE WHEN b.plan_credit_period_end>t AND (l.sku<>'credits_monthly' OR b.direct_license_id=p_license
        OR w IS NOT DISTINCT FROM l.saved_window) THEN b.plan_credits_used ELSE 0 END);
  ELSE
    IF b.direct_license_id IS DISTINCT FROM p_license THEN RETURN; END IF;
    target:='commission';
    used:=CASE WHEN b.plan_credit_period_start>=m OR b.plan_credit_period_end>t THEN b.plan_credits_used ELSE 0 END;
  END IF;
  quota:=public.site_plan_credit_allowance(target,CASE WHEN p_attach THEN b.addons_count ELSE 0 END);
  IF quota IS NULL OR quota<=0 THEN RAISE EXCEPTION 'Missing licensed plan allowance'; END IF;
  -- Reservation settlement identifies a generation by BOTH period bounds. A
  -- release or attachment must not reuse the former site's generation, even
  -- when both entitlements share the same UTC month or Stripe anniversary.
  IF NOT p_attach OR b.direct_license_id IS DISTINCT FROM p_license THEN w:=t;
  ELSIF ends=b.plan_credit_period_end THEN w:=b.plan_credit_period_start; END IF;
  is_same:=b.plan_credit_period_end>t;
  -- Established credit guard recomputes on tier changes from OLD usage. Write
  -- the real target usage in a separate classified adjustment under the SAME
  -- row lock. No temporary credit is observable outside this transaction.
  UPDATE public.billing SET plan=target,direct_license_id=CASE WHEN p_attach THEN p_license END,
    direct_license_period_end=CASE WHEN p_attach THEN l.current_period_end END,
    addons_count=CASE WHEN p_attach THEN b.addons_count ELSE 0 END,
    plan_credit_source=CASE WHEN p_attach THEN 'direct_license' ELSE 'direct_license_released' END,
    plan_credit_period_start=w,plan_credit_period_end=ends,plan_credit_anchor=NULL,
    plan_credit_allowance=quota,plan_credits_used=used,
    monthly_credits_used=CASE WHEN is_same THEN b.monthly_credits_used ELSE 0 END,
    plan_credits_available=greatest(quota-used,0) WHERE id=b.id;
  UPDATE public.billing SET plan_credit_allowance=quota,plan_credits_available=greatest(quota-used,0)
    WHERE id=b.id RETURNING * INTO after_row;
  IF after_row.plan IS DISTINCT FROM target OR after_row.plan_credits_available<>greatest(quota-used,0) THEN
    RAISE EXCEPTION 'Direct license credit projection mismatch'; END IF;
  INSERT INTO public.credit_transactions(site_id,amount,transaction_type,description,metadata)
    VALUES(p_site,after_row.plan_credits_available-b.plan_credits_available,'plan_credit_reset','Direct license included allowance',
      jsonb_build_object('credit_bucket','plan','license_id',p_license,'period_start',w,'period_end',ends,
        'allowance',quota,'used',used,'attached',p_attach));
END;
$$;
REVOKE ALL ON FUNCTION public.direct_license_credit_transition(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.direct_license_renew_locked(p_site uuid,p_license uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE b public.billing%ROWTYPE; l public.stripe_direct_licenses%ROWTYPE; outcome text:='not_due'; old_start timestamptz;
BEGIN
  SELECT * INTO STRICT b FROM public.billing WHERE site_id=p_site FOR UPDATE;
  SELECT * INTO STRICT l FROM public.stripe_direct_licenses WHERE id=p_license;
  old_start:=b.plan_credit_period_start;
  IF b.direct_license_id IS DISTINCT FROM p_license THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Retry changed billing binding'; END IF;
  IF l.status<>'active' OR l.site_id IS DISTINCT FROM p_site OR l.current_period_end<=clock_timestamp() OR
    b.status IS DISTINCT FROM 'active' OR NOT EXISTS(SELECT FROM public.sites WHERE id=p_site AND archived_at IS NULL) THEN
    -- Lifetime archive/inactivity may be reversed; defer detach to lifecycle
    -- writer rather than losing the license's consumed counter. Zero the bucket.
    IF (l.current_period_end IS NULL OR l.current_period_end>clock_timestamp()) AND
      (b.status IS DISTINCT FROM 'active' OR EXISTS(SELECT FROM public.sites WHERE id=p_site AND archived_at IS NOT NULL)) THEN
      IF b.plan_credit_source<>'direct_license_inactive' THEN
        UPDATE public.billing SET plan_credits_available=0,plan_credit_source='direct_license_inactive' WHERE id=b.id;
        INSERT INTO public.credit_transactions(site_id,amount,transaction_type,description,metadata)
          VALUES(p_site,-b.plan_credits_available,'plan_credit_expiry','Inactive direct license',jsonb_build_object('credit_bucket','plan'));
      END IF;
      outcome:='inactive';
    ELSE
      PERFORM public.direct_license_credit_transition(p_site,p_license,false); outcome:='stripe_managed';
    END IF;
  ELSIF b.plan_credit_source='direct_license_inactive' OR (b.plan_credit_period_end<=clock_timestamp() AND l.sku<>'credits_monthly') THEN
    PERFORM public.direct_license_credit_transition(p_site,p_license,true); outcome:='reset';
  END IF;
  SELECT * INTO STRICT b FROM public.billing WHERE site_id=p_site;
  RETURN jsonb_build_object('success',true,'outcome',outcome,'credits_granted',CASE WHEN outcome='reset'
    AND old_start IS DISTINCT FROM b.plan_credit_period_start THEN b.plan_credits_available ELSE 0 END,'credits_available',b.credits_available);
END;
$$;
REVOKE ALL ON FUNCTION public.direct_license_renew_locked(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Preserve installed ACLs, wrappers, expiry, grace and AppSumo branches. Abort
-- on a missing/ambiguous seam rather than replacing an unreviewed function.
DO $patch$
DECLARE r record; body text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.effective_site_plan(uuid)','IF b.plan IN (''engine'',''foundry'',''enterprise'')',
      $s$IF b.direct_license_id IS NOT NULL THEN
        RETURN coalesce((SELECT l.plan_id FROM public.stripe_direct_licenses l WHERE l.id=b.direct_license_id
          AND l.site_id=b.site_id AND l.status='active' AND l.plan_id=b.plan AND
          (l.current_period_end IS NULL OR (l.current_period_start<=v_now AND l.current_period_end>v_now))), 'commission');
      END IF;$s$),
    ('public.renew_site_plan_credits(uuid)','IF b.trial_ends_at <= clock_timestamp()',
      $s$IF b.direct_license_id IS NOT NULL THEN RETURN public.direct_license_renew_locked(p_site_id,b.direct_license_id); END IF;$s$),
    ('public.reset_site_plan_credit_period(uuid,timestamptz,timestamptz,numeric,text)','-- Legacy Stripe metadata',
      $s$IF b.direct_license_id IS NOT NULL THEN RETURN public.direct_license_renew_locked(p_site_id,b.direct_license_id); END IF;
      IF EXISTS(SELECT FROM public.direct_license_checkout_guards WHERE site_id=p_site_id) AND (p_source IS DISTINCT FROM 'workflow' OR
        p_allowance IS DISTINCT FROM public.site_plan_credit_allowance(b.plan,b.addons_count) OR
        p_period_start IS DISTINCT FROM (date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') OR
        p_period_end IS DISTINCT FROM ((date_trunc('month',now() AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC')) AND b.stripe_subscription_id IS NULL THEN
        RAISE EXCEPTION 'Invalid post-license refill'; END IF;$s$),
    ('public.apply_site_partner_license(uuid,uuid,uuid)','IF billing_record.stripe_subscription_id IS NOT NULL THEN',
      $s$IF billing_record.direct_license_id IS NOT NULL THEN RAISE EXCEPTION 'DIRECT_LICENSE_SITE_CONFLICT'; END IF;$s$),
    ('public.guard_startup_trial_billing()','OR (NEW.stripe_subscription_id IS NULL AND NEW.plan IN',
      $s$OR (NEW.direct_license_id IS NOT NULL AND NEW.plan='credits')$s$),
    ('public.claim_site_subscription_checkout(uuid)','INSERT INTO public.site_subscription_checkout_leases',
      $s$PERFORM 1 FROM public.billing WHERE site_id=p_site_id FOR UPDATE;
      PERFORM public.lock_site_license(p_site_id);
      IF EXISTS(SELECT FROM public.billing WHERE site_id=p_site_id AND direct_license_id IS NOT NULL) THEN
        RETURN jsonb_build_object('state','direct_license','token',NULL); END IF;
      -- Stripe Checkout Sessions expire within 24 hours. Include lease time
      -- and a safety margin after the last possible session creation.
      UPDATE public.direct_license_checkout_guards SET blocked_until=clock_timestamp()+interval '26 hours'
        WHERE site_id=p_site_id;$s$)
  ) AS v(sig,seam,injection) LOOP
    body:=pg_get_functiondef(r.sig::regprocedure);
    IF split_part(body,r.seam,2)='' OR strpos(split_part(body,r.seam,2),r.seam)>0 OR split_part(body,r.seam,3)<>'' THEN
      RAISE EXCEPTION 'Direct license prerequisite mismatch: %',r.sig; END IF;
    EXECUTE replace(body,r.seam,r.injection||E'\n  '||r.seam);
  END LOOP;
END;
$patch$;
DO $trigger_inputs$
DECLARE body text:=pg_get_functiondef('public.billing_license_changed()'::regprocedure); side text; seam text;
BEGIN
  FOREACH side IN ARRAY ARRAY['NEW','OLD'] LOOP
    seam:=side||'.trial_converted_at)';
    IF strpos(body,seam)=0 THEN RAISE EXCEPTION 'Missing billing trigger input list'; END IF;
    body:=replace(body,seam,side||'.trial_converted_at,'||side||'.direct_license_id,'||side||'.direct_license_period_end)');
  END LOOP;
  EXECUTE body;
END;
$trigger_inputs$;
COMMIT;