BEGIN;
SET LOCAL lock_timeout = '5s';

-- Apply the Engine rate only to a current email license. Do not reprice
-- historical payments, or change how trials, ordinary plans or grace are billed.
DO $fee$
DECLARE body text := pg_get_functiondef('public.apply_stripe_sale_financial_effects(uuid,text,numeric,text)'::regprocedure);
  seam text := 'WHEN v_plan = ''engine'' THEN 0.06';
BEGIN
  IF array_length(string_to_array(body,seam),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Review sale fee prerequisite'; END IF;
  EXECUTE replace(body,seam,'WHEN v_plan = ''credits'' AND public.effective_site_plan(v_sale.site_id) = ''credits'' THEN 0.06 ' || seam);
END;
$fee$;
COMMIT;