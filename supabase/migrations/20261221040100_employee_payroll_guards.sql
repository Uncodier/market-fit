BEGIN;
SET LOCAL lock_timeout='5s';
-- A historical site-wide close still covers everyone. New closures cover
-- exactly the employees whose receipts were published in that run.
CREATE FUNCTION attendance_private.employee_closed_periods(s uuid,e uuid)
RETURNS SETOF attendance_private.closed_weeks LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT w.* FROM attendance_private.closed_weeks w
  JOIN attendance_private.pay_runs r ON (r.site_id,r.id)=(w.site_id,w.run_id)
  WHERE w.site_id=s AND (r.schedule_key='' OR EXISTS (
    SELECT FROM attendance_private.pay_slips p WHERE (p.site_id,p.run_id,p.employee_id)=(s,w.run_id,e)))
$$;
REVOKE ALL ON FUNCTION attendance_private.employee_closed_periods(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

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
    FROM attendance_private.employee_closed_periods(p_site,employee) w WHERE w.site_id=p_site AND
      ((c.proposed_at>=w.lo AND c.proposed_at<w.hi) OR (c.original_at>=w.lo AND c.original_at<w.hi) OR
       EXISTS (SELECT FROM changed t WHERE t.start_at<w.hi AND (t.start_at>=w.lo OR t.end_at>w.lo)));
    GET DIAGNOSTICS queued=ROW_COUNT;
    IF queued>0 THEN p_decision:='pending_adjustment'; END IF;
  END IF;
  UPDATE public.attendance_corrections SET status=p_decision,reviewed_by=auth.uid(),reviewed_at=clock_timestamp(),review_reason=trim(p_reason)
    WHERE id=p_correction RETURNING * INTO c;
  RETURN public.attendance_correction_receipt(c) || jsonb_build_object('decisionOutcome',c.status);
END $$;

CREATE OR REPLACE FUNCTION public.attendance_timesheet_approve(p_site uuid,p_employee uuid,p_location uuid,p_day date,p_revision text) RETURNS jsonb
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
  FROM attendance_private.employee_closed_periods(p_site,p_employee) w WHERE w.site_id=p_site AND EXISTS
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

CREATE OR REPLACE FUNCTION attendance_private.manual_frozen_evidence(s uuid,e uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.start_at,t.start_source_id),'[]')
  FROM attendance_private.time_rows(s,e) t WHERE EXISTS (
    SELECT FROM attendance_private.employee_closed_periods(s,e) w WHERE w.site_id=s
      AND t.start_at<w.hi AND (t.start_at>=w.lo OR t.end_at>w.lo))
$$;

CREATE OR REPLACE FUNCTION public.attendance_create_manual_punch(p_site uuid,p_employee uuid,p_location uuid,
  p_action text,p_at timestamptz,p_reason text,p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE emp public.attendance_employees; existing public.attendance_punches; neighbors record;
  branch_zone text; frozen jsonb; result uuid;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  IF p_action IS NULL OR p_action NOT IN ('in','out') OR p_at IS NULL OR NOT isfinite(p_at)
    OR p_at>statement_timestamp() OR p_at<'0001-01-01 UTC'::timestamptz OR p_request IS NULL
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid manual attendance';
  END IF;
  SELECT * INTO STRICT emp FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee
    AND user_id IS DISTINCT FROM auth.uid() FOR UPDATE;
  SELECT * INTO existing FROM public.attendance_punches WHERE employee_id=emp.id AND request_id=p_request;
  IF FOUND THEN
    IF (existing.channel,existing.recorded_by,existing.location_id,existing.action,existing.recorded_at,existing.manual_reason)
      IS DISTINCT FROM ('manual'::text,auth.uid(),p_location,p_action,p_at,btrim(p_reason)) THEN
      RAISE EXCEPTION 'Request conflicts';
    END IF;
    RETURN existing.id;
  END IF;
  IF NOT emp.employment_active THEN RAISE EXCEPTION 'Employee unavailable'; END IF;
  PERFORM 1 FROM public.locations WHERE site_id=p_site AND id=p_location AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  SELECT time_zone INTO branch_zone FROM public.attendance_sign_policies WHERE site_id=p_site
    AND location_id=p_location AND configured_at<=p_at ORDER BY version DESC LIMIT 1;

  WITH events AS MATERIALIZED (
    SELECT p.id,p.action,p.location_id,coalesce(c.proposed_at,p.recorded_at) AS at_time
      FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved'
      WHERE p.site_id=p_site AND p.employee_id=emp.id
    UNION ALL
    SELECT c.id,c.action,c.location_id,c.proposed_at FROM public.attendance_corrections c
      WHERE c.site_id=p_site AND c.employee_id=emp.id AND c.status='approved' AND c.punch_id IS NULL
  ) SELECT p.at_time AS prior_at,p.action AS prior_action,p.location_id AS prior_location,
    n.action AS next_action,n.location_id AS next_location INTO neighbors
  FROM (VALUES (1)) seed(i)
  LEFT JOIN LATERAL (SELECT v.* FROM events v WHERE v.at_time<=p_at ORDER BY v.at_time DESC,v.id DESC LIMIT 1) p ON true
  LEFT JOIN LATERAL (SELECT v.* FROM events v WHERE v.at_time>p_at ORDER BY v.at_time,v.id LIMIT 1) n ON true;
  IF neighbors.prior_at=p_at OR (p_action='out' AND (neighbors.prior_action IS DISTINCT FROM 'in' OR neighbors.prior_location IS DISTINCT FROM p_location))
    OR EXISTS (SELECT FROM attendance_private.time_rows(p_site,emp.id) t WHERE t.issue IS NULL AND t.start_at<p_at AND p_at<t.end_at)
    OR (p_action='out' AND neighbors.next_action='out')
    OR (p_action='in' AND (neighbors.prior_action='in' OR neighbors.next_action='in'
      OR (neighbors.next_action='out' AND neighbors.next_location IS DISTINCT FROM p_location))) THEN
    RAISE EXCEPTION 'Conflicting attendance evidence';
  END IF;

  IF EXISTS (SELECT FROM attendance_private.employee_closed_periods(p_site,p_employee) w WHERE w.site_id=p_site AND p_at>=w.lo AND p_at<w.hi) THEN
    RAISE EXCEPTION 'Payroll week is closed';
  END IF;
  frozen:=attendance_private.manual_frozen_evidence(p_site,emp.id);
  INSERT INTO public.attendance_punches(site_id,employee_id,location_id,time_zone,request_id,recorded_by,
    recorded_at,action,channel,presence_result,manual_reason,manual_created_at)
  VALUES(p_site,emp.id,p_location,coalesce(branch_zone,'UTC'),p_request,auth.uid(),p_at,p_action,
    'manual','not_collected',btrim(p_reason),clock_timestamp()) RETURNING id INTO result;
  IF frozen IS DISTINCT FROM attendance_private.manual_frozen_evidence(p_site,emp.id) THEN
    RAISE EXCEPTION 'Punch conflicts with closed payroll';
  END IF;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_add_earning(p_site uuid,p_employee uuid,p_request uuid,p_kind text,p_day date,p_description text,p_amount numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior attendance_private.pay_earnings; term uuid; saved uuid; z text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO prior FROM attendance_private.pay_earnings WHERE site_id=p_site AND request_id=p_request;
  IF FOUND THEN
    IF (prior.employee_id,prior.kind,prior.day,prior.description,prior.amount,prior.actor)
      IS DISTINCT FROM (p_employee,p_kind,p_day,btrim(p_description),p_amount,auth.uid()) THEN
      RAISE EXCEPTION 'Conflicting payroll earning request';
    END IF;
    RETURN prior.id;
  END IF;
  SELECT zone INTO STRICT z FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_day IS NULL OR NOT isfinite(p_day) OR p_day<date '0001-01-01' OR p_day>(statement_timestamp() AT TIME ZONE z)::date
    OR p_day<=attendance_private.paid_through(p_site,p_employee) THEN RAISE EXCEPTION 'Date is not open for earnings'; END IF;
  SELECT id INTO STRICT term FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=p_employee AND p_day BETWEEN starts AND ends;
  INSERT INTO attendance_private.pay_earnings(site_id,employee_id,contract_id,request_id,kind,day,description,amount,actor)
    VALUES(p_site,p_employee,term,p_request,p_kind,p_day,btrim(p_description),p_amount,auth.uid()) RETURNING id INTO saved;
  RETURN saved;
END $$;

CREATE OR REPLACE FUNCTION attendance_private.guard_earning_dates() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='pay_contract_ends' THEN
    IF EXISTS(SELECT FROM attendance_private.pay_earnings WHERE contract_id=NEW.contract_id AND day>NEW.ends) THEN
      RAISE EXCEPTION 'Contract end conflicts with a dated earning'; END IF;
  ELSIF TG_TABLE_NAME='attendance_employees' THEN
    IF NEW.last_employment_day IS NOT NULL AND EXISTS(SELECT FROM attendance_private.pay_earnings
      WHERE site_id=NEW.site_id AND employee_id=NEW.id AND day>NEW.last_employment_day) THEN
      RAISE EXCEPTION 'Employment end conflicts with a dated earning'; END IF;
  ELSIF NEW.state='closed' THEN
    IF EXISTS(SELECT FROM attendance_private.pay_earnings a WHERE a.site_id=NEW.site_id AND a.day<NEW.period_start
      AND EXISTS (SELECT FROM jsonb_array_elements(NEW.snapshot->'employees') x WHERE (x->>'employee')::uuid=a.employee_id)
      AND a.day>coalesce(attendance_private.paid_through(NEW.site_id,a.employee_id),'-infinity'::date)) THEN
      RAISE EXCEPTION 'First payroll period would skip a dated earning'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- Batch approval must not evaluate an employee against another contract’s week.
CREATE OR REPLACE FUNCTION public.attendance_validate_ordinary_week(p_site uuid,p_start date,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE cal attendance_private.pay_calendars; emp record; item record; terms attendance_private.pay_terms;
  decision jsonb;queued integer:=0;submitted integer:=0;exceptions integer:=0;checked integer:=0;week_minutes integer;daily_minutes integer;current_day date;
  seen boolean;ok boolean;last_id uuid;sheet jsonb;lo timestamptz;hi timestamptz;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_start IS NULL OR NOT isfinite(p_start) OR NOT EXISTS (
    SELECT FROM attendance_private.pay_terms t WHERE t.site_id=p_site AND t.starts<=p_start+6 AND t.ends>=p_start
      AND t.work_week=extract(isodow FROM p_start)) OR p_start+7>(now() AT TIME ZONE cal.zone)::date THEN RAISE EXCEPTION 'Completed contract week required'; END IF;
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
      IF NOT FOUND OR terms.work_week<>extract(isodow FROM p_start) OR (terms.daily IS NULL AND terms.weekly IS NULL) THEN ok:=false;EXIT;END IF;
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

COMMIT;
