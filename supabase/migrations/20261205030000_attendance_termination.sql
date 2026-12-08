BEGIN;
SET LOCAL lock_timeout = '5s';

-- Inclusive civil day in the employer payroll calendar, not a receipt timestamp.
-- Leave legacy terminations undated until HR explicitly reconciles them.
ALTER TABLE public.attendance_employees ADD COLUMN last_employment_day date
  CHECK (last_employment_day IS NULL OR (isfinite(last_employment_day) AND NOT employment_active AND enrollment_state='deactivated'));

CREATE FUNCTION public.attendance_terminate_employment(p_employee_id uuid,p_last_day date,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.attendance_employees; s uuid; zone_name text;
BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id;
  -- Same site lock as contract writes, cutoff processing and payroll close.
  PERFORM attendance_private.lock_site(s,true);
  SELECT * INTO STRICT e FROM public.attendance_employees WHERE id=p_employee_id AND site_id=s FOR UPDATE;
  IF e.last_employment_day IS NOT NULL OR (NOT e.employment_active AND e.enrollment_state <> 'deactivated') THEN
    RAISE EXCEPTION 'No employment end to record';
  END IF;
  SELECT zone INTO zone_name FROM attendance_private.pay_calendars WHERE site_id=s;
  IF p_last_day IS NULL OR NOT isfinite(p_last_day) OR p_last_day>(statement_timestamp() AT TIME ZONE coalesce(zone_name,'UTC'))::date THEN
    RAISE EXCEPTION 'Select the last employment day, not a future day';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Reason required'; END IF;
  -- Compare frozen earnings, not payment dates or today's roster. A later
  -- remittance or a later week end alone does not invalidate the last day.
  IF EXISTS (SELECT FROM attendance_private.pay_slips ps JOIN attendance_private.pay_runs r ON r.id=ps.run_id
    CROSS JOIN LATERAL jsonb_array_elements(ps.body->'lines') line
    WHERE ps.site_id=s AND ps.employee_id=e.id AND r.state='closed' AND r.period_start+6>p_last_day AND
      (line->'contract'->>'basis'='fixed' AND least(r.period_start+6,(line->'contract'->>'ends')::date)>p_last_day OR
       EXISTS (SELECT FROM jsonb_array_elements(line->'segments') part WHERE (part->'evidence'->>'day')::date>p_last_day))) THEN
    RAISE EXCEPTION 'Last employment day conflicts with closed payroll';
  END IF;
  UPDATE public.attendance_employees SET employment_active=false,enrollment_state='deactivated',pending_reason=NULL,last_employment_day=p_last_day
    WHERE id=e.id RETURNING * INTO e;
  PERFORM attendance_private.event(e,'Last employment day ' || to_char(p_last_day,'YYYY-MM-DD') || ': ' || btrim(p_reason));
  RETURN e.id;
END $$;
REVOKE ALL ON FUNCTION public.attendance_terminate_employment(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_terminate_employment(uuid,date,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.attendance_decide_enrollment(p_employee_id uuid,p_decision text,p_location_id uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.attendance_employees; s uuid;
BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id;
  PERFORM attendance_private.lock_site(s,true);
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Reason required'; END IF;
  SELECT * INTO STRICT e FROM public.attendance_employees WHERE id=p_employee_id;
  IF p_decision='terminated' THEN RAISE EXCEPTION 'Explicit last employment day required'; END IF;
  IF p_decision='active' THEN
    IF e.enrollment_state='deactivated' AND NOT e.employment_active THEN RAISE EXCEPTION 'Employment terminated'; END IF;
    RETURN attendance_private.activate(e,p_location_id,btrim(p_reason));
  ELSIF p_decision='verify' AND e.enrollment_state='pending' THEN
    UPDATE public.attendance_employees SET pending_reason='verification' WHERE id=e.id RETURNING * INTO e;
  ELSIF (p_decision='deactivated' AND e.employment_active) OR (p_decision='rejected' AND e.enrollment_state='pending') THEN
    UPDATE public.attendance_employees SET enrollment_state=p_decision,
      pending_reason=NULL WHERE id=e.id RETURNING * INTO e;
  ELSE RAISE EXCEPTION 'Invalid enrollment decision'; END IF;
  PERFORM attendance_private.event(e,btrim(p_reason)); RETURN e.id;
END $$;

-- Preserve the published contract and any prior audited early end. All pay
-- consumers (including cutoff and ordinary validation) use this projection.
CREATE OR REPLACE VIEW attendance_private.pay_terms AS
  SELECT c.id,c.site_id,c.employee_id,c.starts,least(coalesce(n.ends,c.ends),e.last_employment_day) ends,
    c.contract_type,c.basis,c.rate,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,c.reason,c.actor,c.created_at
  FROM attendance_private.pay_contracts c LEFT JOIN attendance_private.pay_contract_ends n ON n.contract_id=c.id
  JOIN public.attendance_employees e ON (e.site_id,e.id)=(c.site_id,c.employee_id)
  WHERE e.last_employment_day IS NULL OR c.starts<=e.last_employment_day;

-- Direct and template assignments both pass here under pay_lock. Allow a
-- missing historical assignment for an ex-employee, but never extend tenure.
CREATE FUNCTION attendance_private.check_employment_terms() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.attendance_employees e WHERE (e.site_id,e.id)=(NEW.site_id,NEW.employee_id)
    AND (e.employment_active OR NEW.ends<=e.last_employment_day)) THEN
    RAISE EXCEPTION 'Pay terms require confirmed employment covering the assignment';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION attendance_private.check_employment_terms() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER check_employment_terms BEFORE INSERT ON attendance_private.pay_contracts
  FOR EACH ROW EXECUTE FUNCTION attendance_private.check_employment_terms();

CREATE OR REPLACE FUNCTION attendance_private.pay_statement(s uuid,e uuid,d date,z text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE c attendance_private.pay_terms; seg record; lastday date; ordinary integer; extra integer; daily_o integer:=0;weekly_o integer:=0;
  daily_x integer:=0;weekly_x integer:=0; dc integer;wc integer; lines jsonb:='[]'; parts jsonb; issues text[]:='{}';
  g numeric; w numeric; k numeric; gross numeric:=0; held numeric:=0; contribution numeric:=0; earned numeric; om integer; xm integer;
  lo timestamptz:=d::timestamp AT TIME ZONE z; hi timestamptz:=(d+7)::timestamp AT TIME ZONE z;
BEGIN
  IF EXISTS(SELECT FROM attendance_private.time_rows(s,e) r WHERE r.start_at<hi AND (r.end_at>lo OR r.end_at IS NULL AND (r.start_at>=lo OR r.issue='Open clock-in'))
      AND NOT EXISTS(SELECT FROM public.attendance_timesheet_intervals i WHERE i.start_source_id=r.start_source_id AND i.end_source_id=r.end_source_id))
    OR EXISTS(SELECT FROM public.attendance_corrections WHERE site_id=s AND employee_id=e AND status='pending' AND
       (proposed_at>=lo AND proposed_at<hi OR original_at>=lo AND original_at<hi)) THEN issues:=array_append(issues,'Unapproved or unresolved time'); END IF;
  IF EXISTS(SELECT FROM attendance_private.pay_segments(s,e,d,z) x WHERE NOT EXISTS(SELECT FROM attendance_private.pay_terms p
     WHERE p.site_id=s AND p.employee_id=e AND x.day BETWEEN p.starts AND p.ends)) THEN issues:=array_append(issues,'Worked time outside contract'); END IF;
  FOR c IN SELECT * FROM attendance_private.pay_terms WHERE site_id=s AND employee_id=e AND starts<d+7 AND ends>=d ORDER BY starts LOOP
    parts:='[]'; om:=0; xm:=0;
    FOR seg IN SELECT * FROM attendance_private.pay_segments(s,e,d,z) x WHERE x.day BETWEEN c.starts AND c.ends ORDER BY x.day,x.start_at,x.interval_id LOOP
      IF lastday IS DISTINCT FROM seg.day THEN daily_o:=0;daily_x:=0;lastday:=seg.day; END IF;
      ordinary:=least(seg.minutes,CASE WHEN c.daily IS NOT NULL THEN greatest(0,c.daily-daily_o) END,CASE WHEN c.weekly IS NOT NULL THEN greatest(0,c.weekly-weekly_o) END);extra:=seg.minutes-ordinary;
      dc:=CASE WHEN c.daily_cap IS NULL THEN 0 ELSE greatest(0,extra-greatest(0,c.daily_cap-daily_x)) END;
      wc:=CASE WHEN c.weekly_cap IS NULL THEN 0 ELSE greatest(0,extra-greatest(0,c.weekly_cap-weekly_x)) END;
      daily_o:=daily_o+ordinary;weekly_o:=weekly_o+ordinary;daily_x:=daily_x+extra;weekly_x:=weekly_x+extra; om:=om+ordinary;xm:=xm+extra;
      parts:=parts||jsonb_build_object('evidence',to_jsonb(seg),'ordinary',ordinary,'extra',extra,'overDailyCap',dc,'overWeeklyCap',wc,'flagged',greatest(dc,wc));
    END LOOP;
    IF c.basis='hourly' THEN
      IF om+xm=0 THEN issues:=array_append(issues,'No approved payable minutes for hourly assignment'); END IF;
      earned:=c.rate*(om+xm*c.multiplier)/60;
    ELSE
      IF xm>0 THEN issues:=array_append(issues,'Fixed salary overtime requires a separate approved valuation'); END IF;
      earned:=c.rate*(least(d+6,c.ends)-greatest(d,c.starts)+1)/7;
    END IF;
    g:=round(earned,2);w:=round(g*c.withholding_pct/100,2);k:=round(g*c.contribution_pct/100,2);
    gross:=gross+g;held:=held+w;contribution:=contribution+k;
    lines:=lines||jsonb_build_object('contract',to_jsonb(c)-'reason'-'actor','ordinaryMinutes',om,'extraMinutes',xm,'gross',g,'withholding',w,'contribution',k,'segments',parts);
  END LOOP;
  IF EXISTS(SELECT FROM public.attendance_employees emp WHERE emp.id=e AND NOT emp.employment_active AND emp.last_employment_day IS NULL) THEN
    issues:=array_append(issues,'Confirm employment and last employment day with HR');
  END IF;
  IF lines='[]' THEN issues:=array_append(issues,'Missing effective contract'); END IF;
  RETURN jsonb_build_object('employee',e,'name',(SELECT display_name FROM public.attendance_employees WHERE id=e),'lines',lines,'issues',issues,
    'gross',gross,'withholding',held,'contribution',contribution,'net',gross-held);
END $$;
CREATE OR REPLACE FUNCTION attendance_private.pay_snapshot(s uuid,d date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE cal attendance_private.pay_calendars; people jsonb; gross numeric; withheld numeric; contribution numeric; blocked boolean; lo timestamptz; hi timestamptz;
BEGIN
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=s;
  IF d IS NULL OR NOT isfinite(d) OR extract(isodow FROM d)<>cal.week_start OR d+7>(now() AT TIME ZONE cal.zone)::date
    THEN RAISE EXCEPTION 'Select the start of a completed pay week'; END IF;
  lo:=d::timestamp AT TIME ZONE cal.zone; hi:=(d+7)::timestamp AT TIME ZONE cal.zone;
  WITH candidates AS (
    SELECT employee_id FROM attendance_private.pay_terms WHERE site_id=s AND starts<d+7 AND ends>=d UNION
    SELECT a.employee_id FROM public.attendance_timesheet_approvals a JOIN public.attendance_timesheet_intervals i ON i.approval_id=a.id
      WHERE a.site_id=s AND i.start_at<hi AND i.end_at>lo UNION
    SELECT employee_id FROM public.attendance_punches WHERE site_id=s AND recorded_at>=lo AND recorded_at<hi UNION
    SELECT employee_id FROM public.attendance_corrections WHERE site_id=s AND status IN ('approved','pending') AND
      (proposed_at>=lo AND proposed_at<hi OR status='pending' AND original_at>=lo AND original_at<hi) UNION
    -- An undated legacy termination is not proof this person had left by d.
    SELECT id FROM public.attendance_employees WHERE site_id=s AND created_at<hi AND
      (employment_active OR last_employment_day>=d OR enrollment_state='deactivated' AND last_employment_day IS NULL)
  ), slips AS MATERIALIZED (SELECT attendance_private.pay_statement(s,employee_id,d,cal.zone) b FROM candidates)
  SELECT coalesce(jsonb_agg(b ORDER BY b->>'employee'),'[]'),coalesce(sum((b->>'gross')::numeric),0),coalesce(sum((b->>'withholding')::numeric),0),
    coalesce(sum((b->>'contribution')::numeric),0),coalesce(bool_or(jsonb_array_length(b->'issues')>0),true) INTO people,gross,withheld,contribution,blocked FROM slips;
  RETURN jsonb_build_object('employer',cal.employer,'currency',cal.currency,'zone',cal.zone,'periodStart',d,'periodEnd',d+6,'payDate',d+6+cal.pay_lag,
    'employees',people,'gross',gross,'withholding',withheld,'contribution',contribution,'net',gross-withheld,'blocked',blocked);
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
