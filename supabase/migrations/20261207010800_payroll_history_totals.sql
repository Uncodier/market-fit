BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.payroll_run_history(p_site uuid, p_state text, p_offset integer, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_state IS NULL OR p_state NOT IN ('all', 'draft', 'closed')
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000
    OR (p_from IS NULL) <> (p_to IS NULL)
    OR (p_from IS NOT NULL AND (NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_from > p_to)) THEN
    RAISE EXCEPTION 'Invalid payroll history filters or page';
  END IF;

  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC), '[]'::jsonb) FROM (
    SELECT period_start AS period, state, currency, snapshot->'periodEnd' AS "periodEnd",
      snapshot->'payDate' AS "payDate", jsonb_array_length(snapshot->'employees') AS "employeeCount",
      snapshot->'gross' AS gross, snapshot->'net' AS net,
      snapshot->'withholding' AS withholding, snapshot->'contribution' AS contribution
    FROM attendance_private.pay_runs
    WHERE site_id = p_site AND (p_state = 'all' OR state = p_state)
      AND (p_from IS NULL OR period_start + 6 >= p_from)
      AND (p_to IS NULL OR period_start <= p_to)
    ORDER BY period_start DESC LIMIT 26 OFFSET p_offset
  ) q);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_run_history(p_site uuid, p_state text, p_offset integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.payroll_run_history(p_site, p_state, p_offset, NULL::date, NULL::date);
$$;

REVOKE ALL ON FUNCTION public.payroll_run_history(uuid, text, integer),
  public.payroll_run_history(uuid, text, integer, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.payroll_run_history(uuid, text, integer),
  public.payroll_run_history(uuid, text, integer, date, date) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;