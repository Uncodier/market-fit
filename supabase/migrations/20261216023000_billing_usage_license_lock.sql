BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;

-- Forward-only correction to the installed paid-coverage and Startup trial
-- contracts. No account scan, backfill, debit, ledger change or grant.
LOCK TABLE public.billing IN ACCESS EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('public.billing_license_changed()', '3ba6bd6920fcb208d9542dbf310ff7e0'),
      ('public.lock_site_license(uuid)', '41eb721ab66a4c702aab935dff1f98cb'),
      ('public.start_site_startup_trial(uuid,uuid)', 'b7bde069a4bead392468f40b32d8f1e2'),
      ('public.initialize_site_billing(uuid)', 'ee209bf8ce9c201401cbd8bef37e383f'),
      ('public.apply_site_partner_license(uuid,uuid,uuid)', '10314236ae4959e6b68ccccef4a06bca')
    ) AS expected(signature,body_md5)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(expected.signature)
    WHERE p.oid IS NULL OR md5(p.prosrc) <> expected.body_md5 OR NOT p.prosecdef
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
  ) OR to_regprocedure('public.reconcile_site_member_license(uuid)') IS NULL
    OR to_regprocedure('public.active_emergency_workspace_license(public.billing,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'Expected reviewed site, paid coverage, trial and emergency license functions; check schema before applying';
  END IF;

  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.billing'::regclass
      AND tgfoid = 'public.billing_license_changed()'::regprocedure AND NOT tgisinternal
      AND tgenabled = 'O' AND tgqual IS NULL AND tgattr = ''::int2vector
      AND ((tgname = 'license_10_billing_lock' AND tgtype = 31)
        OR (tgname = 'license_20_billing_changed' AND tgtype = 29))) <> 2
    OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.billing'::regclass
      AND NOT tgisinternal AND (tgtype & 3) = 3 AND tgname >= 'zzzzz_billing_license_lock') THEN
    RAISE EXCEPTION 'Unexpected billing trigger bindings/order; review the final BEFORE row image';
  END IF;
END;
$preflight$;

-- Charge receipts reference sites(id): the FK takes KEY SHARE before the
-- debit takes the billing tuple. Plan writers lock billing then sites. The
-- license mutex must exclude other license writers, ownership/archive updates
-- and deletes, not FK checks. NO KEY UPDATE has exactly that compatibility.
CREATE OR REPLACE FUNCTION public.lock_site_license(p_site_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'License writes require READ COMMITTED or SERIALIZABLE';
  END IF;
  PERFORM 1 FROM public.sites WHERE id = p_site_id FOR NO KEY UPDATE;
END;
$$;

-- Trial activation takes its own owner-qualified site lock after billing. A
-- stronger mode there would recreate the same cycle with a waiting charge.
-- Change just that lock in the verified body, retaining authorization rechecks,
-- owner advisory lock, isolation guard, financial writes, owner and ACLs.
DO $trial_lock$
DECLARE
  original text := pg_get_functiondef('public.start_site_startup_trial(uuid,uuid)'::regprocedure);
  site_lock text := 'FROM public.sites WHERE id = p_site_id AND archived_at IS NULL AND user_id = owner_id FOR UPDATE;';
BEGIN
  IF strpos(original, site_lock) = 0 THEN RAISE EXCEPTION 'Expected owner-qualified trial site lock'; END IF;
  EXECUTE replace(original, site_lock, replace(site_lock, 'FOR UPDATE', 'FOR NO KEY UPDATE'));
END;
$trial_lock$;

-- A charge can legitimately change the license if lazy renewal expires a plan.
-- In that case it owns billing before requesting the license mutex. Use the
-- same order for re-initialization and partner activation on existing accounts.
-- Keep the site lock for first issuance, the authorization checks on BOTH sides
-- of the partner mutex, and the existing checks/reads after taking the locks.
DO $existing_billing_first$
DECLARE
  writer record;
  original text;
BEGIN
  FOR writer IN SELECT * FROM (VALUES
    ('public.initialize_site_billing(uuid)',
      'PERFORM 1 FROM public.sites WHERE id = p_site_id AND archived_at IS NULL FOR NO KEY UPDATE;'),
    ('public.apply_site_partner_license(uuid,uuid,uuid)',
      'PERFORM public.lock_site_license(p_site_id);')
  ) AS writers(signature, site_lock) LOOP
    original := pg_get_functiondef(writer.signature::regprocedure);
    IF strpos(original, writer.site_lock) = 0 THEN RAISE EXCEPTION 'Expected site lock in %', writer.signature; END IF;
    EXECUTE replace(original, writer.site_lock,
      E'PERFORM 1 FROM public.billing WHERE site_id = p_site_id FOR UPDATE;\n  ' || writer.site_lock);
  END LOOP;
END;
$existing_billing_first$;

CREATE OR REPLACE FUNCTION public.billing_license_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE target_site_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN RAISE EXCEPTION 'Billing site is immutable'; END IF;
    -- Compare values, not UPDATE OF / caller intent. Include the bindings for
    -- paid add-ons, trial conversion, late renewal and emergency coverage. Keep
    -- this list in sync when adding an entitlement reader or changing a guard.
    IF ROW(NEW.id, NEW.plan, NEW.addons_count, NEW.status, NEW.stripe_customer_id,
           NEW.stripe_subscription_id, NEW.subscription_status, NEW.auto_renew,
           NEW.subscription_end_date, NEW.subscription_current_period_end, NEW.billing_interval,
           NEW.paid_subscription_invoice_id, NEW.paid_subscription_plan, NEW.paid_subscription_addons_count,
           NEW.paid_subscription_period_start, NEW.paid_subscription_period_end, NEW.paid_subscription_paid_at,
           NEW.trial_started_at, NEW.trial_ends_at, NEW.trial_converted_at)
       IS NOT DISTINCT FROM
       ROW(OLD.id, OLD.plan, OLD.addons_count, OLD.status, OLD.stripe_customer_id,
           OLD.stripe_subscription_id, OLD.subscription_status, OLD.auto_renew,
           OLD.subscription_end_date, OLD.subscription_current_period_end, OLD.billing_interval,
           OLD.paid_subscription_invoice_id, OLD.paid_subscription_plan, OLD.paid_subscription_addons_count,
           OLD.paid_subscription_period_start, OLD.paid_subscription_period_end, OLD.paid_subscription_paid_at,
           OLD.trial_started_at, OLD.trial_ends_at, OLD.trial_converted_at) THEN
      IF TG_WHEN = 'BEFORE' THEN RETURN NEW; END IF;
      RETURN NULL;
    END IF;
  END IF;

  target_site_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.site_id ELSE NEW.site_id END;
  PERFORM public.lock_site_license(target_site_id);
  IF TG_WHEN = 'AFTER' THEN
    PERFORM public.reconcile_site_member_license(target_site_id);
    UPDATE public.settings SET social_media = social_media, channels = channels WHERE site_id = target_site_id;
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

-- PostgreSQL orders row triggers by name. Normalize, fence and run all zz*
-- financial/trial guards first: even usage can cause a real tier transition.
ALTER TRIGGER license_10_billing_lock ON public.billing RENAME TO zzzzz_billing_license_lock;
COMMIT;
