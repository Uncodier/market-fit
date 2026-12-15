BEGIN;
-- Read the closed source and verified remittances together. No monetary data or
-- creditor identities become available through ordinary purchasing permissions.
CREATE FUNCTION public.payroll_open_obligations(p_site uuid,p_offset integer DEFAULT 0)
RETURNS TABLE(run_id uuid,period_start date,currency text,kind text,due_date date,outstanding numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR public.current_user_site_role(p_site) IS DISTINCT FROM 'owner'
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Payroll access required'; END IF;
  RETURN QUERY WITH remitted AS (
    SELECT m.run_id,m.kind,sum(m.amount) paid FROM attendance_private.pay_remittances m WHERE m.site_id=p_site GROUP BY m.run_id,m.kind
  ) SELECT r.id,r.period_start,r.currency,b.kind,b.due,b.amount-coalesce(m.paid,0)
    FROM attendance_private.pay_runs r CROSS JOIN LATERAL (VALUES
      ('wages',(r.snapshot->>'net')::numeric,(r.snapshot->>'payDate')::date),
      ('withholding',(r.snapshot->>'withholding')::numeric,NULL::date),
      ('contribution',(r.snapshot->>'contribution')::numeric,NULL::date)
    ) b(kind,amount,due) LEFT JOIN remitted m ON m.run_id=r.id AND m.kind=b.kind
    WHERE r.site_id=p_site AND r.state='closed' AND b.amount>coalesce(m.paid,0)
    ORDER BY r.period_start,r.id,b.kind LIMIT 50 OFFSET p_offset;
END $$;
REVOKE ALL ON FUNCTION public.payroll_open_obligations(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_open_obligations(uuid,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;