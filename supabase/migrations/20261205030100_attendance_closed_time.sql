BEGIN;
SET LOCAL lock_timeout='5s';

-- Evidence for a separate adjustment decision, never an approval or a payroll input.
CREATE TABLE attendance_private.pending_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, run_id uuid NOT NULL,
  employee_id uuid NOT NULL, location_id uuid NOT NULL, work_date date, revision text,
  correction_id uuid REFERENCES public.attendance_corrections, evidence jsonb NOT NULL,
  recorded_by uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CHECK(state='pending'),
  CHECK ((correction_id IS NULL AND revision IS NOT NULL AND work_date IS NOT NULL) OR
         (correction_id IS NOT NULL AND revision IS NULL AND work_date IS NULL)),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY(site_id,location_id) REFERENCES public.locations(site_id,id),
  FOREIGN KEY(site_id,run_id) REFERENCES attendance_private.pay_runs(site_id,id),
  UNIQUE(run_id,employee_id,location_id,work_date,revision), UNIQUE(run_id,correction_id)
);
CREATE INDEX pending_adjustments_review ON attendance_private.pending_adjustments(site_id,recorded_at DESC,id DESC);
ALTER TABLE attendance_private.pending_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.pending_adjustments FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER preserve_adjustment BEFORE UPDATE OR DELETE ON attendance_private.pending_adjustments
  FOR EACH ROW EXECUTE FUNCTION attendance_private.immutable_time();

ALTER TABLE public.attendance_corrections DROP CONSTRAINT attendance_corrections_status_check,
  ADD CHECK(status IN ('pending','approved','rejected','pending_adjustment'));
DROP INDEX public.attendance_correct_once;
CREATE UNIQUE INDEX attendance_correct_once ON public.attendance_corrections(punch_id)
  WHERE status IN ('pending','approved','pending_adjustment');

-- Use the zone frozen into the actual run, not the branch date or current calendar.
CREATE VIEW attendance_private.closed_weeks AS
SELECT site_id,id AS run_id,period_start,
  period_start::timestamp AT TIME ZONE (snapshot->>'zone') AS lo,
  (period_start+7)::timestamp AT TIME ZONE (snapshot->>'zone') AS hi
FROM attendance_private.pay_runs WHERE state='closed';
REVOKE ALL ON attendance_private.closed_weeks FROM PUBLIC,anon,authenticated,service_role;

-- Simulate one proposed correction without ever making it effective. Both the
-- real timeline and the preview use the same pairing and historical zone rules.
CREATE FUNCTION attendance_private.time_rows_with_proposal(s uuid,e uuid,proposal uuid)
RETURNS TABLE(location_id uuid,work_date date,start_source_id uuid,end_source_id uuid,start_correction_id uuid,end_correction_id uuid,
  start_at timestamptz,end_at timestamptz,time_zone text,minutes integer,issue text)
LANGUAGE sql STABLE SET search_path='' AS $$
WITH events AS (
  SELECT p.id,p.location_id,p.action,coalesce(c.proposed_at,p.recorded_at) AS at_time,p.time_zone,c.id AS fix,
    CASE WHEN p.channel='remote_web' OR p.scan_location_id<>p.location_id THEN p.opening_id END AS required_opening
  FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND (c.status='approved' OR c.id=proposal)
  WHERE p.site_id=s AND p.employee_id=e
  UNION ALL
  SELECT c.id,c.location_id,c.action,c.proposed_at,coalesce((SELECT ps.time_zone FROM public.attendance_sign_policies ps
    WHERE ps.site_id=s AND ps.location_id=c.location_id AND ps.configured_at<=c.proposed_at ORDER BY ps.version DESC LIMIT 1),'UTC'),c.id,NULL::uuid
  FROM public.attendance_corrections c WHERE c.site_id=s AND c.employee_id=e AND (c.status='approved' OR c.id=proposal) AND c.punch_id IS NULL
), windowed AS (
  SELECT v.*,lag(action) OVER w AS prev,lead(action) OVER w AS following,lead(action,2) OVER w AS later,
    lead(required_opening) OVER w AS next_required_opening,lead(id) OVER w AS next_id,lead(location_id) OVER w AS next_branch,lead(fix) OVER w AS next_fix,
    lag(at_time) OVER w AS prev_at,lead(at_time) OVER w AS next_at,lead(at_time,2) OVER w AS later_at
  FROM events v WINDOW w AS (ORDER BY at_time,id)
), paired AS (
  SELECT *,coalesce(action='in' AND following='out' AND prev IS DISTINCT FROM 'in' AND later IS DISTINCT FROM 'out'
    AND prev_at IS DISTINCT FROM at_time AND at_time<next_at AND later_at IS DISTINCT FROM next_at AND next_branch=location_id
    AND (next_required_opening IS NULL OR next_required_opening=id),false) AS ok
  FROM windowed
), marked AS (SELECT *,lag(ok) OVER (ORDER BY at_time,id) AS consumed FROM paired)
SELECT location_id,(at_time AT TIME ZONE time_zone)::date,id,CASE WHEN ok THEN next_id END,fix,CASE WHEN ok THEN next_fix END,
  at_time,CASE WHEN ok THEN next_at END,time_zone,CASE WHEN ok THEN round(extract(epoch FROM next_at-at_time)/60)::integer END,
  CASE WHEN ok THEN NULL WHEN action='in' AND following IS NULL THEN 'Open clock-in'
    WHEN action='out' THEN 'Unmatched or ambiguous clock-out' ELSE 'Unmatched or ambiguous clock-in' END
FROM marked WHERE consumed IS NOT TRUE ORDER BY at_time,id
$$;

REVOKE ALL ON FUNCTION attendance_private.time_rows_with_proposal(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION attendance_private.time_rows(s uuid,e uuid)
RETURNS TABLE(location_id uuid,work_date date,start_source_id uuid,end_source_id uuid,start_correction_id uuid,end_correction_id uuid,
  start_at timestamptz,end_at timestamptz,time_zone text,minutes integer,issue text)
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT * FROM attendance_private.time_rows_with_proposal(s,e,NULL) $$;

CREATE OR REPLACE FUNCTION public.attendance_review_correction(p_site uuid,p_correction uuid,p_decision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.attendance_corrections; employee uuid; queued integer;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  -- Same employee lock as punch and request. A re-linked personal account
  -- cannot approve its own adjustment either.
  SELECT e.id INTO STRICT employee FROM public.attendance_employees e JOIN public.attendance_corrections c1 ON c1.employee_id=e.id AND c1.site_id=e.site_id
    WHERE c1.id=p_correction AND e.site_id=p_site AND e.user_id IS DISTINCT FROM auth.uid() FOR UPDATE OF e;
  SELECT * INTO STRICT c FROM public.attendance_corrections WHERE id=p_correction AND requested_by<>auth.uid() FOR UPDATE;
  IF c.status<>'pending' THEN
    IF (CASE WHEN c.status='pending_adjustment' THEN 'approved' ELSE c.status END,c.reviewed_by,c.review_reason) IS DISTINCT FROM (p_decision,auth.uid(),trim(p_reason)) THEN RAISE EXCEPTION 'Already reviewed'; END IF;
    RETURN public.attendance_correction_receipt(c) || jsonb_build_object('decisionOutcome',c.status);
  END IF;
  IF p_decision='approved' THEN
    -- An event outside the week can pair with or unpair a shift inside it. Compare
    -- both timelines as well as the original and proposed point evidence.
    WITH old_rows AS MATERIALIZED (SELECT * FROM attendance_private.time_rows(p_site,employee)),
    new_rows AS MATERIALIZED (SELECT * FROM attendance_private.time_rows_with_proposal(p_site,employee,c.id)),
    changed AS ((TABLE old_rows EXCEPT TABLE new_rows) UNION ALL (TABLE new_rows EXCEPT TABLE old_rows))
    INSERT INTO attendance_private.pending_adjustments(site_id,run_id,employee_id,location_id,correction_id,evidence,recorded_by)
    SELECT p_site,w.run_id,employee,c.location_id,c.id,
      jsonb_build_object('action',c.action,'punchId',c.punch_id,'originalAt',c.original_at,'proposedAt',c.proposed_at),auth.uid()
    FROM attendance_private.closed_weeks w WHERE w.site_id=p_site AND
      ((c.proposed_at>=w.lo AND c.proposed_at<w.hi) OR (c.original_at>=w.lo AND c.original_at<w.hi) OR
       EXISTS (SELECT FROM changed t WHERE t.start_at<w.hi AND (t.start_at>=w.lo OR t.end_at>w.lo)));
    GET DIAGNOSTICS queued=ROW_COUNT;
    IF queued>0 THEN p_decision:='pending_adjustment'; END IF;
  END IF;
  UPDATE public.attendance_corrections SET status=p_decision,reviewed_by=auth.uid(),reviewed_at=clock_timestamp(),review_reason=trim(p_reason)
    WHERE id=p_correction RETURNING * INTO c;
  RETURN public.attendance_correction_receipt(c) || jsonb_build_object('decisionOutcome',c.status);
END $$;

DROP FUNCTION public.attendance_timesheet_approve(uuid,uuid,uuid,date,text);
CREATE FUNCTION public.attendance_timesheet_approve(p_site uuid,p_employee uuid,p_location uuid,p_day date,p_revision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE a public.attendance_timesheet_approvals; sheet jsonb; affected uuid[];
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  PERFORM 1 FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee AND user_id IS DISTINCT FROM auth.uid() FOR UPDATE;
  IF NOT FOUND OR p_revision IS NULL OR length(p_revision)<>64 THEN RAISE EXCEPTION 'Approval unavailable'; END IF;
  SELECT * INTO a FROM public.attendance_timesheet_approvals WHERE (site_id,employee_id,location_id,work_date)=(p_site,p_employee,p_location,p_day);
  IF FOUND THEN
    IF a.revision<>p_revision THEN RAISE EXCEPTION 'Review has changed'; END IF;
    RETURN jsonb_build_object('outcome','approved','approvalId',a.id);
  END IF;
  sheet:=public.attendance_timesheet_review(p_site,p_employee,p_location,p_day);
  IF sheet->>'revision'<>p_revision OR NOT (sheet->>'ready')::boolean THEN RAISE EXCEPTION 'Refresh and resolve time before approval'; END IF;
  SELECT array_agg(w.run_id ORDER BY w.period_start) INTO affected
  FROM attendance_private.closed_weeks w WHERE w.site_id=p_site AND EXISTS
    (SELECT FROM jsonb_to_recordset(sheet->'rows') AS t(start_at timestamptz,end_at timestamptz)
     WHERE t.start_at<w.hi AND t.end_at>w.lo);
  IF affected IS NOT NULL THEN
    INSERT INTO attendance_private.pending_adjustments(site_id,run_id,employee_id,location_id,work_date,revision,evidence,recorded_by)
      SELECT p_site,run,p_employee,p_location,p_day,p_revision,sheet->'rows',auth.uid() FROM unnest(affected) run
      ON CONFLICT(run_id,employee_id,location_id,work_date,revision) DO NOTHING;
    RETURN jsonb_build_object('outcome','pending_adjustment','runIds',affected);
  END IF;
  INSERT INTO public.attendance_timesheet_approvals(site_id,employee_id,location_id,work_date,approved_by,revision)
    VALUES(p_site,p_employee,p_location,p_day,auth.uid(),p_revision) RETURNING * INTO a;
  INSERT INTO public.attendance_timesheet_intervals(approval_id,start_source_id,end_source_id,start_correction_id,end_correction_id,start_at,end_at,time_zone,minutes,classification)
    SELECT a.id,r.start_source_id,r.end_source_id,r.start_correction_id,r.end_correction_id,r.start_at,r.end_at,r.time_zone,r.minutes,'worked'
    FROM jsonb_populate_recordset(NULL::public.attendance_timesheet_intervals,sheet->'rows') r;
  RETURN jsonb_build_object('outcome','approved','approvalId',a.id);
END $$;

REVOKE ALL ON FUNCTION public.attendance_timesheet_approve(uuid,uuid,uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_timesheet_approve(uuid,uuid,uuid,date,text) TO authenticated;

-- Batch validation uses worked minutes and thresholds, never wages. It approves only
-- complete, unadjusted, unambiguous days when the WHOLE employee workweek is ordinary.
CREATE OR REPLACE FUNCTION public.attendance_validate_ordinary_week(p_site uuid,p_start date,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE cal attendance_private.pay_calendars; emp record; item record; terms attendance_private.pay_terms;
  decision jsonb;queued integer:=0;submitted integer:=0;exceptions integer:=0;checked integer:=0;week_minutes integer;daily_minutes integer;current_day date;
  seen boolean;ok boolean;last_id uuid;sheet jsonb;lo timestamptz;hi timestamptz;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_start IS NULL OR NOT isfinite(p_start) OR extract(isodow FROM p_start)<>cal.week_start OR p_start+7>(now() AT TIME ZONE cal.zone)::date THEN RAISE EXCEPTION 'Completed contract week required'; END IF;
  lo:=p_start::timestamp AT TIME ZONE cal.zone; hi:=(p_start+7)::timestamp AT TIME ZONE cal.zone;
  FOR emp IN SELECT e.id,e.user_id FROM public.attendance_employees e WHERE e.site_id=p_site AND (p_after IS NULL OR e.id>p_after)
    AND EXISTS(SELECT FROM public.attendance_punches p WHERE p.employee_id=e.id AND p.recorded_at>=lo AND p.recorded_at<hi)
    ORDER BY e.id LIMIT 25 FOR UPDATE OF e
  LOOP
    last_id:=emp.id;checked:=checked+1;seen:=false;ok:=true;week_minutes:=0;daily_minutes:=0;current_day:=NULL;
    IF emp.user_id=auth.uid() OR EXISTS(SELECT FROM public.attendance_corrections WHERE employee_id=emp.id AND status='pending') THEN exceptions:=exceptions+1;CONTINUE;END IF;
    FOR item IN SELECT * FROM attendance_private.time_rows(p_site,emp.id) t WHERE t.start_at<hi AND
      (t.end_at>lo OR t.end_at IS NULL AND (t.start_at>=lo OR t.issue='Open clock-in')) ORDER BY t.start_at LOOP
      seen:=true;
      IF item.issue IS NOT NULL OR item.start_correction_id IS NOT NULL OR item.end_correction_id IS NOT NULL OR item.minutes<=0
        OR item.start_at<lo OR item.end_at>hi OR item.work_date<>(item.start_at AT TIME ZONE cal.zone)::date
        OR item.work_date<>((item.end_at-interval '1 microsecond') AT TIME ZONE cal.zone)::date THEN ok:=false;EXIT;END IF;
      SELECT * INTO terms FROM attendance_private.pay_terms WHERE employee_id=emp.id AND site_id=p_site AND item.work_date BETWEEN starts AND ends;
      IF NOT FOUND OR (terms.daily IS NULL AND terms.weekly IS NULL) THEN ok:=false;EXIT;END IF;
      IF current_day IS DISTINCT FROM item.work_date THEN daily_minutes:=0;current_day:=item.work_date;END IF;
      daily_minutes:=daily_minutes+item.minutes;week_minutes:=week_minutes+item.minutes;
      IF daily_minutes>terms.daily OR week_minutes>terms.weekly THEN ok:=false;EXIT;END IF;
    END LOOP;
    IF NOT ok OR NOT seen THEN exceptions:=exceptions+1;CONTINUE;END IF;
    FOR item IN SELECT DISTINCT t.location_id,t.work_date FROM attendance_private.time_rows(p_site,emp.id) t
        WHERE t.start_at>=lo AND t.start_at<hi ORDER BY t.work_date,t.location_id LOOP
      sheet:=public.attendance_timesheet_review(p_site,emp.id,item.location_id,item.work_date);
      IF sheet->>'approval' IS NOT NULL THEN CONTINUE; END IF;
      IF (sheet->>'ready')::boolean IS NOT TRUE THEN exceptions:=exceptions+1;CONTINUE;END IF;
      decision:=public.attendance_timesheet_approve(p_site,emp.id,item.location_id,item.work_date,sheet->>'revision');
      IF decision->>'outcome'='approved' THEN submitted:=submitted+1; ELSE queued:=queued+1; END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('approvedDays',submitted,'pendingAdjustmentDays',queued,'reviewEmployees',exceptions,'checkedEmployees',checked,'next',CASE WHEN checked=25 THEN last_id END);
END $$;

-- Cursor covers ties; return review evidence but never amounts, statements or transfer data.
CREATE FUNCTION public.attendance_pending_adjustments(p_site uuid,p_before timestamptz DEFAULT NULL,p_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR ((p_before IS NULL)<>(p_id IS NULL)) THEN
    RAISE EXCEPTION 'Adjustment review unavailable'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.recorded_at DESC,q.id DESC),'[]') FROM (
    SELECT a.id,a.recorded_at,a.recorded_by,a.employee_id,e.display_name,a.location_id,l.name AS branch,
      a.run_id,w.period_start,a.work_date,a.correction_id,a.evidence
    FROM attendance_private.pending_adjustments a JOIN attendance_private.closed_weeks w USING(site_id,run_id)
    JOIN public.attendance_employees e ON (e.site_id,e.id)=(a.site_id,a.employee_id)
    JOIN public.locations l ON (l.site_id,l.id)=(a.site_id,a.location_id)
    WHERE a.site_id=p_site AND (p_before IS NULL OR (a.recorded_at,a.id)<(p_before,p_id))
    ORDER BY a.recorded_at DESC,a.id DESC LIMIT 21) q);
END $$;
REVOKE ALL ON FUNCTION public.attendance_pending_adjustments(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_pending_adjustments(uuid,timestamptz,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
