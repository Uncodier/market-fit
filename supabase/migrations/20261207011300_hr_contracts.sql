BEGIN;
SET LOCAL lock_timeout = '5s';

-- The same effective terms serve Payroll, employee profiles and the HR register.
CREATE FUNCTION public.hr_contracts(p_site uuid, p_search text, p_status text, p_offset integer, p_contract uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cur text; zone_name text; today date;
BEGIN
  IF (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  PERFORM attendance_private.pay_lock(p_site);
  IF p_search IS NULL OR length(p_search)>100 OR p_status IS NULL OR p_status NOT IN ('all','active','upcoming','expired')
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid contract query'; END IF;
  SELECT currency,zone INTO cur,zone_name FROM attendance_private.pay_calendars WHERE site_id=p_site;
  today := (statement_timestamp() AT TIME ZONE zone_name)::date;
  RETURN (WITH registry AS (
    SELECT c.id,c.employee_id,e.display_name AS employee,c.contract_type,c.starts,c.ends,c.basis,c.rate,
      CASE WHEN c.starts>today THEN 'upcoming' WHEN c.ends<today THEN 'expired' ELSE 'active' END AS status,
      c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,c.reason,
      e.last_employment_day,
      n.contract_id IS NULL AND c.starts<c.ends AS revisable
    FROM attendance_private.pay_terms c
    JOIN public.attendance_employees e ON (e.site_id,e.id)=(c.site_id,c.employee_id)
    LEFT JOIN attendance_private.pay_contract_ends n ON n.contract_id=c.id
    WHERE c.site_id=p_site AND (p_contract IS NULL OR c.id=p_contract)
      AND (strpos(lower(e.display_name),lower(p_search))>0 OR strpos(lower(c.contract_type),lower(p_search))>0)
  ), filtered AS (
    SELECT * FROM registry WHERE p_status='all' OR status=p_status
  ), page AS (
    SELECT * FROM filtered ORDER BY starts DESC,id DESC LIMIT 50 OFFSET p_offset
  ) SELECT jsonb_build_object('currency',cur,'count',(SELECT count(*) FROM filtered),
    'rows',coalesce(jsonb_agg(to_jsonb(page) - CASE WHEN p_contract IS NULL THEN
      ARRAY['multiplier','daily','weekly','daily_cap','weekly_cap','withholding_pct','contribution_pct','reason','last_employment_day','revisable'] ELSE ARRAY[]::text[] END
      ORDER BY starts DESC,id DESC),'[]'::jsonb)) FROM page);
END $$;

-- End and replace in the same transaction. Neither published terms nor closed
-- payroll are overwritten; any failed assignment rolls back the early end.
CREATE FUNCTION public.hr_revise_contract(p_site uuid,p_contract uuid,p_starts date,p_ends date,p_basis text,p_rate numeric,p_multiplier numeric,
  p_daily integer,p_weekly integer,p_daily_cap integer,p_weekly_cap integer,p_withholding numeric,p_contribution numeric,p_reason text,p_type text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms; last_day date;
BEGIN
  IF (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT c FROM attendance_private.pay_terms WHERE site_id=p_site AND id=p_contract;
  SELECT last_employment_day INTO last_day FROM public.attendance_employees WHERE site_id=p_site AND id=c.employee_id;
  IF p_starts IS NULL OR p_starts<=c.starts OR p_starts>c.ends
    OR (last_day IS NOT NULL AND coalesce(p_ends,date '9999-12-31')>last_day)
    OR EXISTS(SELECT FROM attendance_private.pay_earnings WHERE site_id=p_site AND contract_id=c.id AND day>=p_starts)
    THEN RAISE EXCEPTION 'Invalid revision date or existing payroll earnings'; END IF;
  PERFORM public.payroll_end_contract(p_site,c.id,p_starts-1,p_reason);
  RETURN public.payroll_assign(p_site,c.employee_id,p_starts,p_ends,p_basis,p_rate,p_multiplier,p_daily,p_weekly,
    p_daily_cap,p_weekly_cap,p_withholding,p_contribution,p_reason,p_type);
END $$;

REVOKE ALL ON FUNCTION public.hr_contracts(uuid,text,text,integer,uuid),
  public.hr_revise_contract(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hr_contracts(uuid,text,text,integer,uuid),
  public.hr_revise_contract(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text)
  TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;