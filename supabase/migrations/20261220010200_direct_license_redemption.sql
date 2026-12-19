BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION public.redeem_direct_license_checked(p_actor_id uuid,p_license_id uuid,p_site_id uuid,p_customer_id text,p_checkout_token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE; b public.billing%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE id=p_license_id
    AND purchaser_email=public.direct_license_actor_email(p_actor_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License unavailable'; END IF;
  SELECT * INTO b FROM public.billing WHERE site_id=p_site_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DIRECT_LICENSE_BILLING_REQUIRED'; END IF;
  PERFORM public.lock_site_license(p_site_id);
  IF NOT public.direct_license_manager(p_site_id,p_actor_id) OR
    l.purchaser_email IS DISTINCT FROM public.direct_license_actor_email(p_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License unavailable'; END IF;
  IF l.status<>'active' OR l.current_period_start>clock_timestamp() OR l.current_period_end<=clock_timestamp() OR
    (l.site_id IS NOT NULL AND l.site_id<>p_site_id) THEN RAISE EXCEPTION 'DIRECT_LICENSE_UNAVAILABLE'; END IF;
  -- A Stripe customer alone is not a paid plan, but an already-open regular
  -- checkout can outlive its lease. The trusted server may attest the current
  -- provider state under its leased customer identity. Consume proof atomically.
  IF p_customer_id IS NOT NULL OR p_checkout_token IS NOT NULL THEN
    IF p_customer_id IS DISTINCT FROM b.stripe_customer_id OR p_customer_id IS NULL OR p_checkout_token IS NULL THEN
      RAISE EXCEPTION 'DIRECT_LICENSE_CUSTOMER_REVIEW'; END IF;
    DELETE FROM public.site_subscription_checkout_leases WHERE site_id=p_site_id AND token=p_checkout_token AND lease_until>clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'DIRECT_LICENSE_CUSTOMER_REVIEW'; END IF;
    INSERT INTO public.direct_license_checkout_guards VALUES(p_site_id,'-infinity') ON CONFLICT(site_id) DO UPDATE SET blocked_until='-infinity';
  END IF;
  IF b.direct_license_id IS DISTINCT FROM p_license_id AND b.stripe_customer_id IS NOT NULL AND
    NOT EXISTS(SELECT FROM public.direct_license_checkout_guards WHERE site_id=p_site_id AND blocked_until<=clock_timestamp()) THEN
    RAISE EXCEPTION 'DIRECT_LICENSE_CUSTOMER_REVIEW'; END IF;
  INSERT INTO public.direct_license_checkout_guards(site_id) VALUES(p_site_id) ON CONFLICT DO NOTHING;
  UPDATE public.stripe_direct_licenses SET site_id=p_site_id WHERE id=p_license_id AND site_id IS NULL;
  PERFORM public.direct_license_credit_transition(p_site_id,p_license_id,true);
END;
$$;
CREATE FUNCTION public.redeem_direct_license(p_actor_id uuid,p_license_id uuid,p_site_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT public.redeem_direct_license_checked(p_actor_id,p_license_id,p_site_id,NULL,NULL);
$$;

CREATE FUNCTION public.direct_license_release_locked(p_license_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE b public.billing%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.billing WHERE direct_license_id=p_license_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.stripe_direct_licenses SET saved_window=coalesce(current_period_start,
    date_trunc('month',b.plan_credit_period_end AT TIME ZONE 'UTC'-interval '1 microsecond') AT TIME ZONE 'UTC'),
    saved_plan_used=b.plan_credits_used WHERE id=p_license_id;
  PERFORM public.direct_license_credit_transition(b.site_id,p_license_id,false);
END;
$$;

CREATE FUNCTION public.deactivate_direct_license(p_actor_id uuid,p_license_id uuid,p_expected_site_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE id=p_license_id
    AND purchaser_email=public.direct_license_actor_email(p_actor_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License unavailable'; END IF;
  IF l.sku='credits_monthly' OR l.status<>'active' THEN RAISE EXCEPTION 'DIRECT_LICENSE_NONTRANSFERABLE'; END IF;
  IF p_expected_site_id IS NULL OR l.site_id IS DISTINCT FROM p_expected_site_id THEN RAISE EXCEPTION 'DIRECT_LICENSE_SITE_CHANGED'; END IF;
  PERFORM 1 FROM public.billing WHERE site_id=l.site_id FOR UPDATE;
  PERFORM public.lock_site_license(l.site_id);
  IF NOT public.direct_license_manager(l.site_id,p_actor_id) OR
    l.purchaser_email IS DISTINCT FROM public.direct_license_actor_email(p_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License unavailable'; END IF;
  PERFORM public.direct_license_release_locked(l.id);
  UPDATE public.stripe_direct_licenses SET site_id=NULL WHERE id=l.id;
END;
$$;

-- A browser cannot disassociate a grant, change its expiry or forge a new
-- projection. Ordinary invoice settlement cannot replace an attached license.
-- Top-ups, wallet operations and ordinary billing contact edits remain valid.
CREATE FUNCTION public.guard_direct_license_billing() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE;
BEGIN
  -- Definer RPCs (including legacy upsert_billing) still carry the caller's
  -- JWT/SET ROLE through all triggers. Do not rely on current_user here.
  IF TG_OP='DELETE' THEN
    IF OLD.direct_license_id IS NOT NULL THEN RAISE EXCEPTION 'Release the linked license before deleting its billing'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND OLD.direct_license_id IS NULL AND NEW.direct_license_id IS NULL THEN RETURN NEW; END IF;
  IF (coalesce(auth.role(),'') IN ('anon','authenticated') OR current_setting('role',true) IN ('anon','authenticated')) AND
    (TG_OP='INSERT' OR ROW(NEW.direct_license_id,NEW.direct_license_period_end) IS DISTINCT FROM
      ROW(OLD.direct_license_id,OLD.direct_license_period_end)) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License binding is server managed'; END IF;
  IF NEW.direct_license_id IS NOT NULL THEN
    SELECT * INTO l FROM public.stripe_direct_licenses WHERE id=NEW.direct_license_id;
    IF l.site_id IS DISTINCT FROM NEW.site_id OR l.plan_id IS DISTINCT FROM NEW.plan OR
      NEW.stripe_subscription_id IS NOT NULL OR NEW.paid_subscription_invoice_id IS NOT NULL OR
      NEW.subscription_status IN ('canceled','cancelled','incomplete_expired') OR
      NEW.direct_license_period_end IS DISTINCT FROM l.current_period_end OR NEW.plan_credit_source NOT IN ('direct_license','direct_license_inactive') THEN
      RAISE EXCEPTION 'DIRECT_LICENSE_SITE_CONFLICT'; END IF;
    IF TG_OP='UPDATE' AND OLD.direct_license_id IS NOT NULL AND l.current_period_end<=clock_timestamp() AND
      (NEW.plan_credits_available>OLD.plan_credits_available OR (NEW.plan_credits_available<OLD.plan_credits_available
        AND NEW.credits_used>OLD.credits_used)) THEN
      RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='Paid period ended during admission; retry'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zzzzy_direct_license_billing BEFORE INSERT OR UPDATE OR DELETE ON public.billing
  FOR EACH ROW EXECUTE FUNCTION public.guard_direct_license_billing();
REVOKE ALL ON FUNCTION public.guard_direct_license_billing(),public.direct_license_release_locked(uuid),
  public.redeem_direct_license_checked(uuid,uuid,uuid,text,uuid),
  public.redeem_direct_license(uuid,uuid,uuid),public.deactivate_direct_license(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.redeem_direct_license(uuid,uuid,uuid),public.redeem_direct_license_checked(uuid,uuid,uuid,text,uuid),
  public.deactivate_direct_license(uuid,uuid,uuid) TO service_role;
COMMIT;