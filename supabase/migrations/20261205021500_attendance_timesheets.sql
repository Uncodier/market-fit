BEGIN;
SET LOCAL lock_timeout='5s';

-- One immutable review per employee, branch and clock-in local date. Only
-- approved evidence is available to downstream payroll (never raw candidates).
CREATE TABLE public.attendance_timesheet_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, employee_id uuid NOT NULL,
  location_id uuid NOT NULL, work_date date NOT NULL, approved_by uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT clock_timestamp(), revision text NOT NULL,
  UNIQUE(site_id,employee_id,location_id,work_date),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY(site_id,location_id) REFERENCES public.locations(site_id,id)
);
CREATE INDEX attendance_timesheet_period ON public.attendance_timesheet_approvals(site_id,work_date);
CREATE TABLE public.attendance_timesheet_intervals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), approval_id uuid NOT NULL REFERENCES public.attendance_timesheet_approvals,
  start_source_id uuid NOT NULL UNIQUE, end_source_id uuid NOT NULL UNIQUE,
  start_correction_id uuid REFERENCES public.attendance_corrections, end_correction_id uuid REFERENCES public.attendance_corrections,
  start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at>start_at), time_zone text NOT NULL,
  minutes integer NOT NULL CHECK(minutes>=0), classification text NOT NULL CHECK(classification='worked')
);
CREATE INDEX attendance_timesheet_batch ON public.attendance_timesheet_intervals(approval_id);
ALTER TABLE public.attendance_timesheet_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_timesheet_intervals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_timesheet_approvals, public.attendance_timesheet_intervals FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION attendance_private.immutable_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Approved time is immutable'; END $$;
CREATE TRIGGER immutable_approval BEFORE DELETE OR UPDATE ON public.attendance_timesheet_approvals FOR EACH ROW EXECUTE FUNCTION attendance_private.immutable_time();
CREATE TRIGGER immutable_interval BEFORE DELETE OR UPDATE ON public.attendance_timesheet_intervals FOR EACH ROW EXECUTE FUNCTION attendance_private.immutable_time();

-- Pair on the employee timeline BEFORE filtering by date or branch. Ambiguous
-- runs, timestamp ties, unmatched events and cross-branch pairs are incidents.
CREATE FUNCTION attendance_private.time_rows(s uuid,e uuid)
RETURNS TABLE(location_id uuid,work_date date,start_source_id uuid,end_source_id uuid,start_correction_id uuid,end_correction_id uuid,
  start_at timestamptz,end_at timestamptz,time_zone text,minutes integer,issue text)
LANGUAGE sql STABLE SET search_path='' AS $$
WITH events AS (
  SELECT p.id,p.location_id,p.action,coalesce(c.proposed_at,p.recorded_at) AS at_time,p.time_zone,c.id AS fix
  FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved'
  WHERE p.site_id=s AND p.employee_id=e
  UNION ALL
  SELECT c.id,c.location_id,c.action,c.proposed_at,coalesce((SELECT ps.time_zone FROM public.attendance_sign_policies ps
    WHERE ps.site_id=s AND ps.location_id=c.location_id AND ps.configured_at<=c.proposed_at ORDER BY ps.version DESC LIMIT 1),'UTC'),c.id
  FROM public.attendance_corrections c WHERE c.site_id=s AND c.employee_id=e AND c.status='approved' AND c.punch_id IS NULL
), windowed AS (
  SELECT v.*,lag(action) OVER w AS prev,lead(action) OVER w AS following,lead(action,2) OVER w AS later,
    lead(id) OVER w AS next_id,lead(location_id) OVER w AS next_branch,lead(fix) OVER w AS next_fix,
    lag(at_time) OVER w AS prev_at,lead(at_time) OVER w AS next_at,lead(at_time,2) OVER w AS later_at
  FROM events v WINDOW w AS (ORDER BY at_time,id)
), paired AS (
  SELECT *,coalesce(action='in' AND following='out' AND prev IS DISTINCT FROM 'in' AND later IS DISTINCT FROM 'out'
    AND prev_at IS DISTINCT FROM at_time AND at_time<next_at AND later_at IS DISTINCT FROM next_at AND next_branch=location_id,false) AS ok
  FROM windowed
), marked AS (SELECT *,lag(ok) OVER (ORDER BY at_time,id) AS consumed FROM paired)
SELECT location_id,(at_time AT TIME ZONE time_zone)::date,id,CASE WHEN ok THEN next_id END,fix,CASE WHEN ok THEN next_fix END,
  at_time,CASE WHEN ok THEN next_at END,time_zone,CASE WHEN ok THEN round(extract(epoch FROM next_at-at_time)/60)::integer END,
  CASE WHEN ok THEN NULL WHEN action='in' AND following IS NULL THEN 'Open clock-in'
    WHEN action='out' THEN 'Unmatched or ambiguous clock-out' ELSE 'Unmatched or ambiguous clock-in' END
FROM marked WHERE consumed IS NOT TRUE ORDER BY at_time,id
$$;

CREATE FUNCTION attendance_private.time_sheet(s uuid,e uuid,l uuid,d date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' SET timezone='UTC' AS $$
WITH items AS (SELECT r.* FROM attendance_private.time_rows(s,e) r WHERE r.location_id=l AND r.work_date=d ORDER BY r.start_at,r.start_source_id LIMIT 502),
summary AS (SELECT coalesce(jsonb_agg(to_jsonb(items) ORDER BY start_at,start_source_id),'[]') AS rows,
  coalesce(bool_and(issue IS NULL AND d<(now() AT TIME ZONE time_zone)::date),false) AND count(*) BETWEEN 1 AND 500 AS ready FROM items),
pending AS (SELECT EXISTS(SELECT FROM public.attendance_corrections WHERE site_id=s AND employee_id=e AND status='pending') AS has_pending)
SELECT jsonb_build_object('rows',rows,'pending',has_pending,'ready',ready AND NOT has_pending,'revision',encode(sha256(convert_to(rows::text,'UTF8')),'hex')) FROM summary,pending
$$;

CREATE FUNCTION public.attendance_timesheet_review(p_site uuid,p_employee uuid,p_location uuid,p_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE a public.attendance_timesheet_approvals; sheet jsonb;
BEGIN
  IF NOT public.attendance_is_admin(p_site) OR p_day IS NULL OR NOT isfinite(p_day) OR NOT EXISTS(SELECT FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee)
    OR NOT EXISTS(SELECT FROM public.locations WHERE site_id=p_site AND id=p_location) THEN RAISE EXCEPTION 'Review unavailable'; END IF;
  SELECT * INTO a FROM public.attendance_timesheet_approvals WHERE (site_id,employee_id,location_id,work_date)=(p_site,p_employee,p_location,p_day);
  IF FOUND THEN
    SELECT jsonb_build_object('ready',false,'pending',false,'approval',a.id,'approvedAt',a.approved_at,'revision',a.revision,
      'rows',jsonb_agg(to_jsonb(i) ORDER BY i.start_at)) INTO sheet FROM public.attendance_timesheet_intervals i WHERE i.approval_id=a.id;
  ELSE
    sheet:=attendance_private.time_sheet(p_site,p_employee,p_location,p_day);
    IF jsonb_array_length(sheet->'rows')>500 THEN RAISE EXCEPTION 'Review limit exceeded'; END IF;
  END IF;
  RETURN sheet;
END $$;

CREATE FUNCTION public.attendance_timesheet_approve(p_site uuid,p_employee uuid,p_location uuid,p_day date,p_revision text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE a public.attendance_timesheet_approvals; sheet jsonb;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  PERFORM 1 FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee AND user_id IS DISTINCT FROM auth.uid() FOR UPDATE;
  IF NOT FOUND OR p_revision IS NULL OR length(p_revision)<>64 THEN RAISE EXCEPTION 'Approval unavailable'; END IF;
  SELECT * INTO a FROM public.attendance_timesheet_approvals WHERE (site_id,employee_id,location_id,work_date)=(p_site,p_employee,p_location,p_day);
  IF FOUND THEN
    IF a.revision<>p_revision THEN RAISE EXCEPTION 'Review has changed'; END IF;
    RETURN a.id;
  END IF;
  sheet:=public.attendance_timesheet_review(p_site,p_employee,p_location,p_day);
  IF sheet->>'revision'<>p_revision OR NOT (sheet->>'ready')::boolean THEN RAISE EXCEPTION 'Refresh and resolve time before approval'; END IF;
  INSERT INTO public.attendance_timesheet_approvals(site_id,employee_id,location_id,work_date,approved_by,revision)
    VALUES(p_site,p_employee,p_location,p_day,auth.uid(),p_revision) RETURNING * INTO a;
  INSERT INTO public.attendance_timesheet_intervals(approval_id,start_source_id,end_source_id,start_correction_id,end_correction_id,start_at,end_at,time_zone,minutes,classification)
    SELECT a.id,r.start_source_id,r.end_source_id,r.start_correction_id,r.end_correction_id,r.start_at,r.end_at,r.time_zone,r.minutes,'worked'
    FROM jsonb_populate_recordset(NULL::public.attendance_timesheet_intervals,sheet->'rows') r;
  RETURN a.id;
END $$;

-- Correction review already holds the same site/employee locks as approval.
-- Check the resulting employee timeline, not just NEW's date: moving an
-- overnight checkout (even across branches/dates) can change an earlier day.
CREATE FUNCTION attendance_private.check_closed_time() RETURNS trigger LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
BEGIN
  IF EXISTS(WITH closed AS MATERIALIZED (SELECT * FROM public.attendance_timesheet_approvals WHERE site_id=NEW.site_id AND employee_id=NEW.employee_id),
    revised AS (SELECT a.id,encode(sha256(convert_to(jsonb_agg(to_jsonb(r) ORDER BY r.start_at,r.start_source_id)::text,'UTF8')),'hex') AS revision
      FROM attendance_private.time_rows(NEW.site_id,NEW.employee_id) r JOIN closed a USING(location_id,work_date) GROUP BY a.id)
    SELECT FROM closed a LEFT JOIN revised r USING(id) WHERE a.revision IS DISTINCT FROM r.revision) THEN
    RAISE EXCEPTION 'Correction conflicts with immutable approved time';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER check_closed_time AFTER INSERT OR UPDATE ON public.attendance_corrections FOR EACH ROW WHEN (NEW.status='approved') EXECUTE FUNCTION attendance_private.check_closed_time();

-- A subsequent change of branch time zone must not reopen a closed local date.
-- Normal clock operations hold the employee lock and use a server timestamp.
CREATE FUNCTION attendance_private.check_closed_punch_day() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS(SELECT FROM public.attendance_timesheet_approvals WHERE site_id=NEW.site_id AND employee_id=NEW.employee_id
    AND location_id=NEW.location_id AND work_date=(NEW.recorded_at AT TIME ZONE NEW.time_zone)::date) THEN
    RAISE EXCEPTION 'Punch conflicts with immutable approved time';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_closed_punch_day BEFORE INSERT ON public.attendance_punches FOR EACH ROW EXECUTE FUNCTION attendance_private.check_closed_punch_day();

-- Return a complete bounded export or fail; never silently truncate payroll evidence.
CREATE FUNCTION public.attendance_timesheet_export(p_site uuid,p_from date,p_through date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE rows jsonb;
BEGIN
  IF NOT public.attendance_is_admin(p_site) OR p_from IS NULL OR p_through IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_through)
    OR p_through-p_from NOT BETWEEN 0 AND 30 THEN RAISE EXCEPTION 'Invalid export scope'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(src) ORDER BY work_date,employee_id,start_at,id),'[]') INTO rows FROM (
    SELECT a.work_date,a.employee_id,a.location_id,a.approved_at,a.approved_by,i.*
    FROM public.attendance_timesheet_approvals a JOIN public.attendance_timesheet_intervals i ON i.approval_id=a.id
    WHERE a.site_id=p_site AND a.work_date BETWEEN p_from AND p_through LIMIT 5001) src;
  IF jsonb_array_length(rows)>5000 THEN RAISE EXCEPTION 'Narrow export period'; END IF;
  RETURN rows;
END $$;
REVOKE ALL ON FUNCTION public.attendance_timesheet_review(uuid,uuid,uuid,date),public.attendance_timesheet_approve(uuid,uuid,uuid,date,text),public.attendance_timesheet_export(uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_timesheet_review(uuid,uuid,uuid,date),public.attendance_timesheet_approve(uuid,uuid,uuid,date,text),public.attendance_timesheet_export(uuid,date,date) TO authenticated;
REVOKE ALL ON FUNCTION attendance_private.immutable_time(),attendance_private.time_rows(uuid,uuid),attendance_private.time_sheet(uuid,uuid,uuid,date),attendance_private.check_closed_time(),attendance_private.check_closed_punch_day() FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
