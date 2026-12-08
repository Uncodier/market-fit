BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.payroll_run_history(p_site uuid, p_state text, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_state IS NULL OR p_state NOT IN ('all', 'draft', 'closed')
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
    RAISE EXCEPTION 'Invalid payroll history filter or page';
  END IF;

  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC), '[]'::jsonb) FROM (
    SELECT period_start AS period, state FROM attendance_private.pay_runs
    WHERE site_id = p_site AND (p_state = 'all' OR state = p_state)
    ORDER BY period_start DESC LIMIT 26 OFFSET p_offset
  ) q);
END $$;

REVOKE ALL ON FUNCTION public.payroll_run_history(uuid, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.payroll_run_history(uuid, text, integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;