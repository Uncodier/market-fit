BEGIN;
SET LOCAL lock_timeout = '5s';

-- Some installations retain the historical named allowlist, others have no
-- plan check. Keep the old expression intact; never relax the binding check
-- (a plain billing.plan update cannot create a Credits Monthly entitlement).
DO $check$
DECLARE expr text;
BEGIN
  PERFORM 'public.stripe_direct_licenses'::regclass;
  SELECT pg_get_expr(conbin,conrelid) INTO expr FROM pg_constraint
    WHERE conrelid='public.billing'::regclass AND conname='billing_plan_check' AND contype='c';
  IF FOUND THEN
    ALTER TABLE public.billing DROP CONSTRAINT billing_plan_check;
    EXECUTE format('ALTER TABLE public.billing ADD CONSTRAINT billing_plan_check CHECK ((%s) OR plan=''credits'')',expr);
  END IF;
END;
$check$;
COMMIT;