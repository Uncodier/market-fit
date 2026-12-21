BEGIN;
SET LOCAL lock_timeout='5s';

-- Company owns the default workweek. Published terms retain their own week
-- boundary so changing the default cannot reclassify existing overtime.
ALTER TABLE public.settings ADD COLUMN week_start integer NOT NULL DEFAULT 1 CHECK (week_start BETWEEN 1 AND 7);
ALTER TABLE attendance_private.pay_contracts
  ADD COLUMN frequency text NOT NULL DEFAULT 'weekly' CHECK(frequency IN ('weekly','biweekly','semimonthly','monthly')),
  ADD COLUMN rate_unit text,
  ADD COLUMN pay_lag integer CHECK(pay_lag BETWEEN 0 AND 31),
  ADD COLUMN attendance_required boolean NOT NULL DEFAULT true,
  ADD COLUMN work_week integer CHECK(work_week BETWEEN 1 AND 7),
  ADD CONSTRAINT payroll_rate_unit CHECK (CASE WHEN basis='hourly' THEN attendance_required AND rate_unit='hourly'
    ELSE rate_unit IN ('monthly','weekly') END);

-- No updates to frozen rows: NULL units, lag and week identify old terms.
CREATE OR REPLACE VIEW attendance_private.pay_terms AS
  SELECT c.id,c.site_id,c.employee_id,c.starts,least(coalesce(n.ends,c.ends),e.last_employment_day) ends,
    c.contract_type,c.basis,c.rate,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,c.reason,c.actor,c.created_at,
    c.frequency,coalesce(c.rate_unit,CASE WHEN c.basis='fixed' THEN 'weekly' ELSE 'hourly' END) rate_unit,
    coalesce(c.pay_lag,k.pay_lag) pay_lag,c.attendance_required,coalesce(c.work_week,k.week_start) work_week
  FROM attendance_private.pay_contracts c LEFT JOIN attendance_private.pay_contract_ends n ON n.contract_id=c.id
  JOIN public.attendance_employees e ON (e.site_id,e.id)=(c.site_id,c.employee_id)
  JOIN attendance_private.pay_calendars k ON k.site_id=c.site_id
  WHERE e.last_employment_day IS NULL OR c.starts<=e.last_employment_day;

ALTER TABLE attendance_private.pay_runs
  ADD COLUMN schedule_key text NOT NULL DEFAULT '',
  DROP CONSTRAINT pay_runs_site_id_period_start_key,
  ADD UNIQUE(site_id,period_start,schedule_key);
CREATE INDEX pay_slips_employee_period ON attendance_private.pay_slips(site_id,employee_id,run_id);
-- Do not extend an old weekly authorization to new pay frequencies.
ALTER TABLE attendance_private.pay_cutoffs ADD COLUMN by_contract boolean NOT NULL DEFAULT false;

DROP FUNCTION public.payroll_calendar(uuid,integer,integer);
DROP FUNCTION public.payroll_assign(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text);
DROP FUNCTION public.hr_revise_contract(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text);

CREATE FUNCTION attendance_private.paid_through(s uuid,e uuid) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT max((r.snapshot->>'periodEnd')::date) FROM attendance_private.pay_runs r
  WHERE r.site_id=s AND r.state='closed' AND (r.schedule_key='' OR EXISTS (
    SELECT FROM attendance_private.pay_slips p WHERE p.site_id=s AND p.employee_id=e AND p.run_id=r.id))
$$;

CREATE FUNCTION public.payroll_assign(p_site uuid,p_employee uuid,p_starts date,p_ends date,p_basis text,p_rate numeric,p_multiplier numeric,
  p_daily integer,p_weekly integer,p_daily_cap integer,p_weekly_cap integer,p_withholding numeric,p_contribution numeric,p_reason text,p_type text,
  p_frequency text,p_pay_lag integer,p_attendance_required boolean,p_rate_unit text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid; week integer;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  p_ends:=coalesce(p_ends,date '9999-12-31');
  IF p_rate_unit IS NULL OR p_pay_lag IS NULL OR p_starts<date '0001-01-01' OR p_ends>date '9999-12-31'
    OR p_starts<=attendance_private.paid_through(p_site,p_employee)
    OR EXISTS(SELECT FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=p_employee AND starts<=p_ends AND ends>=p_starts)
    THEN RAISE EXCEPTION 'Invalid schedule, overlapping contract or closed period'; END IF;
  SELECT week_start INTO week FROM public.settings WHERE site_id=p_site;
  INSERT INTO attendance_private.pay_contracts(site_id,employee_id,starts,ends,basis,rate,multiplier,daily,weekly,daily_cap,weekly_cap,
    withholding_pct,contribution_pct,reason,actor,contract_type,frequency,pay_lag,attendance_required,rate_unit,work_week)
    VALUES(p_site,p_employee,p_starts,p_ends,p_basis,p_rate,p_multiplier,p_daily,p_weekly,p_daily_cap,p_weekly_cap,
      p_withholding,p_contribution,btrim(p_reason),auth.uid(),btrim(p_type),p_frequency,p_pay_lag,p_attendance_required,p_rate_unit,coalesce(week,1))
    RETURNING id INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_end_contract(p_site uuid,p_contract uuid,p_end date,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT c FROM attendance_private.pay_terms WHERE id=p_contract AND site_id=p_site;
  IF p_end IS NULL OR p_end<c.starts OR p_end>=c.ends OR p_end<attendance_private.paid_through(p_site,c.employee_id)
    THEN RAISE EXCEPTION 'Invalid change or closed period'; END IF;
  INSERT INTO attendance_private.pay_contract_ends VALUES(c.id,p_end,btrim(p_reason),auth.uid(),clock_timestamp());
END $$;

CREATE FUNCTION public.hr_revise_contract(p_site uuid,p_contract uuid,p_starts date,p_ends date,p_basis text,p_rate numeric,p_multiplier numeric,
  p_daily integer,p_weekly integer,p_daily_cap integer,p_weekly_cap integer,p_withholding numeric,p_contribution numeric,p_reason text,p_type text,
  p_frequency text,p_pay_lag integer,p_attendance_required boolean,p_rate_unit text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms;
BEGIN
  IF (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT c FROM attendance_private.pay_terms WHERE id=p_contract AND site_id=p_site;
  IF p_starts IS NULL OR p_starts<=c.starts OR p_starts>c.ends
    OR EXISTS(SELECT FROM attendance_private.pay_earnings WHERE site_id=p_site AND contract_id=c.id AND day>=p_starts)
    THEN RAISE EXCEPTION 'Invalid revision date or existing payroll earnings'; END IF;
  PERFORM public.payroll_end_contract(p_site,c.id,p_starts-1,p_reason);
  RETURN public.payroll_assign(p_site,c.employee_id,p_starts,p_ends,p_basis,p_rate,p_multiplier,p_daily,p_weekly,
    p_daily_cap,p_weekly_cap,p_withholding,p_contribution,p_reason,p_type,p_frequency,p_pay_lag,p_attendance_required,p_rate_unit);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_template_assign(p_site uuid,p_template uuid,p_employee uuid,p_starts date,p_ends date,p_rate numeric,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms;v uuid;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT src.* INTO STRICT c FROM attendance_private.pay_templates t JOIN attendance_private.pay_terms src ON src.site_id=t.site_id AND src.id=t.source_contract
    WHERE t.site_id=p_site AND t.id=p_template;
  v:=public.payroll_assign(p_site,p_employee,p_starts,p_ends,c.basis,p_rate,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,
    c.withholding_pct,c.contribution_pct,p_reason,c.contract_type,c.frequency,c.pay_lag,c.attendance_required,c.rate_unit);
  INSERT INTO attendance_private.pay_template_assignments VALUES(v,p_template);
  RETURN v;
END $$;

DROP FUNCTION public.payroll_templates(uuid,integer);
CREATE FUNCTION public.payroll_templates(p_site uuid,p_offset integer DEFAULT 0) RETURNS TABLE(id uuid,label text,basis text,contract_type text,multiplier numeric,
 daily integer,weekly integer,daily_cap integer,weekly_cap integer,withholding_pct numeric,contribution_pct numeric,
 frequency text,pay_lag integer,attendance_required boolean,rate_unit text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$ BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR public.current_user_site_role(p_site) IS DISTINCT FROM 'owner'
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  RETURN QUERY SELECT t.id,t.label,c.basis,c.contract_type,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,
    c.frequency,c.pay_lag,c.attendance_required,c.rate_unit
    FROM attendance_private.pay_templates t JOIN attendance_private.pay_terms c ON c.site_id=t.site_id AND c.id=t.source_contract
    WHERE t.site_id=p_site ORDER BY t.label,t.id LIMIT 50 OFFSET p_offset;
END $$;

CREATE OR REPLACE FUNCTION public.hr_contracts(p_site uuid,p_search text,p_status text,p_offset integer,p_contract uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars; result jsonb;
BEGIN
  cal:=attendance_private.ensure_calendar(p_site);
  result:=attendance_private.hr_contracts(p_site,p_search,p_status,p_offset,p_contract);
  RETURN result || jsonb_build_object('currency',cal.currency,'rows',(
    SELECT coalesce(jsonb_agg(x || jsonb_build_object('frequency',c.frequency,'pay_lag',c.pay_lag,
      'rate_unit',c.rate_unit,'attendance_required',c.attendance_required) ORDER BY n),'[]')
    FROM jsonb_array_elements(result->'rows') WITH ORDINALITY a(x,n)
    JOIN attendance_private.pay_terms c ON c.site_id=p_site AND c.id=(x->>'id')::uuid));
END $$;

CREATE OR REPLACE FUNCTION public.payroll_setup(p_site uuid,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars;
BEGIN
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  cal:=attendance_private.ensure_calendar(p_site);
  RETURN jsonb_build_object('calendar',CASE WHEN cal.site_id IS NOT NULL THEN to_jsonb(cal)-'actor'-'company_managed' END,
    'automaticDrafts',EXISTS(SELECT FROM attendance_private.pay_cutoffs WHERE site_id=p_site AND enabled AND by_contract AND authorized_by=auth.uid()),
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]') FROM (SELECT e.id,e.display_name name,
      (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.starts DESC),'[]') FROM (SELECT id,starts,ends,contract_type,basis,rate,rate_unit
        FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=e.id ORDER BY starts DESC LIMIT 8) v) assignments
      FROM public.attendance_employees e WHERE site_id=p_site ORDER BY e.display_name,e.id LIMIT 50 OFFSET p_offset) q));
END $$;

CREATE OR REPLACE FUNCTION public.payroll_employee_setup(p_site uuid,p_employee uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars;
BEGIN
  cal:=attendance_private.ensure_calendar(p_site);
  RETURN jsonb_build_object('calendar',CASE WHEN cal.site_id IS NOT NULL THEN to_jsonb(cal)-'actor'-'company_managed' END,
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT e.id,e.display_name name,
      (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.starts DESC),'[]') FROM (
        SELECT id,starts,ends,contract_type,basis,rate,rate_unit FROM attendance_private.pay_terms
        WHERE site_id=p_site AND employee_id=e.id ORDER BY starts DESC LIMIT 8
      ) v) assignments FROM public.attendance_employees e WHERE e.site_id=p_site AND e.id=p_employee
        AND (e.employment_active OR e.enrollment_state='deactivated')) q));
END $$;

REVOKE ALL ON FUNCTION attendance_private.paid_through(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $$DECLARE f regprocedure; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.payroll_assign(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text,text,integer,boolean,text)'::regprocedure,
    'public.hr_revise_contract(uuid,uuid,date,date,text,numeric,numeric,integer,integer,integer,integer,numeric,numeric,text,text,text,integer,boolean,text)'::regprocedure,
    'public.payroll_templates(uuid,integer)'::regprocedure] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f);
  END LOOP;
END $$;
-- Fail closed during rollout. The next migration scopes attendance and earnings;
-- only the final migration enables scheduled review and automatic preparation.
REVOKE ALL ON FUNCTION public.payroll_review(uuid,date,text),public.payroll_review_period(uuid,date,date,text),
  public.payroll_process_cutoffs(),public.payroll_configure_cutoff(uuid,date,boolean) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;