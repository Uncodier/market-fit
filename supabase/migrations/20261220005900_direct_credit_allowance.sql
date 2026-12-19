BEGIN;
-- Keep every installed legacy branch, signature and grant. Credits uses the
-- engine add-on increment, but its own separate 50-credit base. Abort on a
-- changed allowance contract instead of silently replacing existing quotas.
DO $allowance$
DECLARE sig regprocedure:='public.site_plan_credit_allowance(text,integer)'::regprocedure;
  body text:=pg_get_functiondef(sig); seam text:='RETURN CASE lower(trim(p_plan))';
BEGIN
  IF strpos(body,seam)=0 OR public.site_plan_credit_allowance('engine',2)-public.site_plan_credit_allowance('engine',0)<>2
    OR public.site_plan_credit_allowance('credits',0)<>0 THEN RAISE EXCEPTION 'Unexpected plan allowance prerequisite'; END IF;
  EXECUTE replace(body,seam,$s$IF lower(trim(p_plan))='credits' THEN
    RETURN 50 + public.site_plan_credit_allowance('engine',p_addons)-public.site_plan_credit_allowance('engine',0);
  END IF;
  $s$||seam);
END;
$allowance$;
COMMIT;