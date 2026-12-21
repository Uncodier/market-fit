BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.settings ADD COLUMN legal_name text CHECK (length(btrim(legal_name)) <= 120);
-- Existing calendars were explicitly published as immutable. Never opt them in.
ALTER TABLE attendance_private.pay_calendars ADD COLUMN company_managed boolean NOT NULL DEFAULT false;

CREATE FUNCTION attendance_private.calendar_editable(s uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM attendance_private.pay_calendars WHERE site_id=s AND company_managed)
    AND NOT EXISTS (SELECT FROM attendance_private.pay_contracts WHERE site_id=s)
    AND NOT EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=s)
    AND NOT EXISTS (SELECT FROM attendance_private.pay_cutoffs WHERE site_id=s AND enabled)
$$;

-- Keep the original freeze trigger for deletes and for every other payroll table.
CREATE FUNCTION attendance_private.guard_company_calendar() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.site_id IS DISTINCT FROM OLD.site_id OR NOT NEW.company_managed
     OR NOT attendance_private.calendar_editable(OLD.site_id) THEN
    RAISE EXCEPTION 'Immutable payroll record';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER pay_frozen ON attendance_private.pay_calendars;
CREATE TRIGGER pay_frozen BEFORE DELETE ON attendance_private.pay_calendars
  FOR EACH ROW EXECUTE FUNCTION attendance_private.pay_frozen();
CREATE TRIGGER guard_company_calendar BEFORE UPDATE ON attendance_private.pay_calendars
  FOR EACH ROW EXECUTE FUNCTION attendance_private.guard_company_calendar();

-- Reuse Company business hours, including the legacy single-object format.
CREATE FUNCTION attendance_private.company_payroll_details(s uuid)
RETURNS TABLE(employer text, currency text, zone text) LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(nullif(btrim(c.legal_name),''),nullif(btrim(t.name),'')),
    coalesce(upper(btrim(c.currency)),'USD'),
    coalesce(nullif(btrim(coalesce(c.business_hours #>> '{0,timezone}', c.business_hours->>'timezone')),''),'America/Mexico_City')
  FROM public.sites t LEFT JOIN public.settings c ON c.site_id=t.id WHERE t.id=s
$$;

-- Called under the same site lock as contract publication, cutoffs and close.
-- A missing/unsupported company value is not permission to change currency.
CREATE FUNCTION attendance_private.ensure_calendar(s uuid) RETURNS attendance_private.pay_calendars
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars; company record;
BEGIN
  IF (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  PERFORM attendance_private.pay_lock(s);
  SELECT * INTO cal FROM attendance_private.pay_calendars WHERE site_id=s;
  IF FOUND AND NOT attendance_private.calendar_editable(s) THEN RETURN cal; END IF;
  SELECT * INTO STRICT company FROM attendance_private.company_payroll_details(s);
  IF (cal.employer,cal.currency,cal.zone) IS NOT DISTINCT FROM (company.employer,company.currency,company.zone) THEN RETURN cal; END IF;
  IF company.employer IS NULL OR length(company.employer)>120
     OR company.currency NOT IN ('USD','EUR','GBP','CAD','MXN','AUD')
     OR NOT EXISTS(SELECT FROM pg_catalog.pg_timezone_names WHERE name=company.zone) THEN RETURN NULL; END IF;
  INSERT INTO attendance_private.pay_calendars(site_id,employer,currency,zone,week_start,pay_lag,actor,company_managed)
    VALUES(s,company.employer,company.currency,company.zone,1,0,auth.uid(),true)
    ON CONFLICT(site_id) DO UPDATE SET employer=excluded.employer,currency=excluded.currency,zone=excluded.zone
    RETURNING * INTO cal;
  RETURN cal;
END $$;

-- If Company changed after the owner opened a form, require a fresh review
-- rather than binding a rate, draft or cutoff to stale company details.
CREATE FUNCTION attendance_private.check_initial_calendar() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF attendance_private.calendar_editable(NEW.site_id) AND NOT EXISTS (
    SELECT FROM attendance_private.pay_calendars c
    JOIN attendance_private.company_payroll_details(NEW.site_id) d USING(employer,currency,zone)
    WHERE c.site_id=NEW.site_id
  ) THEN RAISE EXCEPTION 'Reload company payroll settings'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_initial_calendar BEFORE INSERT ON attendance_private.pay_contracts
  FOR EACH ROW EXECUTE FUNCTION attendance_private.check_initial_calendar();
CREATE TRIGGER check_initial_calendar BEFORE INSERT ON attendance_private.pay_runs
  FOR EACH ROW EXECUTE FUNCTION attendance_private.check_initial_calendar();
CREATE TRIGGER check_initial_calendar BEFORE INSERT ON attendance_private.pay_cutoffs
  FOR EACH ROW EXECUTE FUNCTION attendance_private.check_initial_calendar();

DROP FUNCTION public.payroll_calendar(uuid,text,text,text,integer,integer);
CREATE FUNCTION public.payroll_calendar(p_site uuid,p_week integer,p_lag integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (attendance_private.ensure_calendar(p_site)).site_id IS NULL THEN RAISE EXCEPTION 'Check company payroll settings'; END IF;
  UPDATE attendance_private.pay_calendars SET week_start=p_week,pay_lag=p_lag,actor=auth.uid() WHERE site_id=p_site;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_setup(p_site uuid,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars;
BEGIN
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  cal:=attendance_private.ensure_calendar(p_site);
  RETURN jsonb_build_object('calendar',CASE WHEN cal.site_id IS NOT NULL THEN
    to_jsonb(cal)-'actor'-'company_managed' || jsonb_build_object('editable',attendance_private.calendar_editable(p_site)) END,
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]') FROM (SELECT e.id,e.display_name name,
      (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.starts DESC),'[]') FROM (SELECT id,starts,ends,contract_type,basis,rate,daily,weekly,daily_cap,weekly_cap,multiplier,withholding_pct,contribution_pct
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
        SELECT id,starts,ends,contract_type,basis,rate FROM attendance_private.pay_terms
        WHERE site_id=p_site AND employee_id=e.id ORDER BY starts DESC LIMIT 8
      ) v) assignments FROM public.attendance_employees e WHERE e.site_id=p_site AND e.id=p_employee
        AND (e.employment_active OR e.enrollment_state='deactivated')) q));
END $$;

-- Reuse the scoped HR register and its filtering and pagination checks.
ALTER FUNCTION public.hr_contracts(uuid,text,text,integer,uuid) SET SCHEMA attendance_private;
CREATE FUNCTION public.hr_contracts(p_site uuid,p_search text,p_status text,p_offset integer,p_contract uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars; result jsonb;
BEGIN
  cal:=attendance_private.ensure_calendar(p_site);
  result:=attendance_private.hr_contracts(p_site,p_search,p_status,p_offset,p_contract);
  RETURN result || jsonb_build_object('currency',cal.currency);
END $$;

REVOKE ALL ON FUNCTION attendance_private.calendar_editable(uuid),attendance_private.guard_company_calendar(),
  attendance_private.company_payroll_details(uuid),attendance_private.ensure_calendar(uuid),
  attendance_private.check_initial_calendar(),attendance_private.hr_contracts(uuid,text,text,integer,uuid),
  public.payroll_calendar(uuid,integer,integer), public.hr_contracts(uuid,text,text,integer,uuid),
  public.payroll_setup(uuid,integer),public.payroll_employee_setup(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_calendar(uuid,integer,integer),public.hr_contracts(uuid,text,text,integer,uuid),
  public.payroll_setup(uuid,integer),public.payroll_employee_setup(uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;