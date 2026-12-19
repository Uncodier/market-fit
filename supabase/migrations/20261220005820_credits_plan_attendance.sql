BEGIN;
SET LOCAL lock_timeout = '5s';

-- Same attendance allowance as Engine while paid. Preserve the existing
-- attendance billing treatment of other plans (including temporary coverage).
DO $attendance$
DECLARE body text := pg_get_functiondef('attendance_private.usage(uuid)'::regprocedure);
  seam text := 'WHEN ''engine'' THEN 10';
BEGIN
  IF array_length(string_to_array(body,seam),1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Review attendance capacity prerequisite'; END IF;
  EXECUTE replace(body,seam,'WHEN ''credits'' THEN CASE WHEN public.effective_site_plan(s)=''credits'' THEN 10 ELSE 0 END ' || seam);
END;
$attendance$;
COMMIT;