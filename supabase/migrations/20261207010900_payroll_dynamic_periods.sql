BEGIN;
SET LOCAL lock_timeout = '5s';

-- The approved interval is the rounding origin, not the pay cut or midnight.
-- Adjacent cuts thus conserve the original elapsed minutes, including across DST.
CREATE FUNCTION attendance_private.pay_period_segments(s uuid,e uuid,d date,last_day date,z text)
RETURNS TABLE(day date,interval_id uuid,approval_id uuid,branch uuid,source_in uuid,source_out uuid,
  correction_in uuid,correction_out uuid,start_at timestamptz,end_at timestamptz,minutes integer)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT d+n,i.id,a.id,a.location_id,i.start_source_id,i.end_source_id,i.start_correction_id,i.end_correction_id,
    greatest(i.start_at,t.lo),least(i.end_at,t.hi),
    (round(extract(epoch FROM least(i.end_at,t.hi)-i.start_at)/60)
     -round(extract(epoch FROM greatest(i.start_at,t.lo)-i.start_at)/60))::integer
  FROM public.attendance_timesheet_approvals a JOIN public.attendance_timesheet_intervals i ON i.approval_id=a.id
  CROSS JOIN LATERAL generate_series(greatest(0,(i.start_at AT TIME ZONE z)::date-d),
    least(last_day-d,((i.end_at-interval '1 microsecond') AT TIME ZONE z)::date-d)) n
  CROSS JOIN LATERAL (SELECT (d+n)::timestamp AT TIME ZONE z lo,(d+n+1)::timestamp AT TIME ZONE z hi) t
  WHERE a.site_id=s AND a.employee_id=e AND i.start_at<(last_day+1)::timestamp AT TIME ZONE z
    AND i.end_at>d::timestamp AT TIME ZONE z AND t.lo<t.hi AND i.start_at<t.hi AND i.end_at>t.lo
$$;

CREATE FUNCTION attendance_private.pay_period_statement(s uuid,e uuid,d date,last_day date,z text,week_start integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE
  -- Earlier days of the first workweek affect allowances, but earn nothing in this run.
  first_week date:=d-mod(extract(isodow FROM d)::integer-week_start+7,7);
  week_of_segment date; prior_week date; prior_day date; c attendance_private.pay_terms; seg record;
  lo timestamptz:=first_week::timestamp AT TIME ZONE z; hi timestamptz:=(last_day+1)::timestamp AT TIME ZONE z;
  daily_o integer:=0; weekly_o integer:=0; daily_x integer:=0; weekly_x integer:=0;
  ordinary integer; extra integer; dc integer; wc integer; om integer; xm integer;
  earned numeric; g numeric; w numeric; k numeric; gross numeric:=0; held numeric:=0; contribution numeric:=0;
  issues text[]:='{}'; lines jsonb:='[]'; parts jsonb;
BEGIN
  IF EXISTS(SELECT FROM attendance_private.time_rows(s,e) r WHERE r.start_at<hi AND
    (r.end_at>lo OR r.end_at IS NULL AND (r.start_at>=lo OR r.issue='Open clock-in')) AND NOT EXISTS (
      SELECT FROM public.attendance_timesheet_intervals i JOIN public.attendance_timesheet_approvals a ON a.id=i.approval_id
      WHERE a.site_id=s AND a.employee_id=e AND i.start_source_id=r.start_source_id AND i.end_source_id=r.end_source_id
        AND i.start_at=r.start_at AND i.end_at=r.end_at)) OR EXISTS (
    SELECT FROM public.attendance_corrections WHERE site_id=s AND employee_id=e AND status='pending' AND
      (proposed_at>=lo AND proposed_at<hi OR original_at>=lo AND original_at<hi)) THEN
    issues:=array_append(issues,'Unapproved or unresolved time');
  END IF;
  IF EXISTS(SELECT FROM attendance_private.pay_period_segments(s,e,first_week,last_day,z) x WHERE NOT EXISTS (
    SELECT FROM attendance_private.pay_terms p WHERE p.site_id=s AND p.employee_id=e AND x.day BETWEEN p.starts AND p.ends)) THEN
    issues:=array_append(issues,'Worked time outside contract');
  END IF;

  -- Nonoverlapping assignments in chronological order. Ordinary and extra counters
  -- carry across branches/contract versions; only the configured weekday resets a week.
  FOR c IN SELECT * FROM attendance_private.pay_terms WHERE site_id=s AND employee_id=e
    AND starts<=last_day AND ends>=first_week ORDER BY starts,id LOOP
    om:=0; xm:=0; parts:='[]';
    FOR seg IN SELECT * FROM attendance_private.pay_period_segments(s,e,greatest(first_week,c.starts),least(last_day,c.ends),z)
      ORDER BY day,start_at,interval_id LOOP
      IF prior_day IS DISTINCT FROM seg.day THEN
        daily_o:=0; daily_x:=0; prior_day:=seg.day;
        week_of_segment:=seg.day-mod(extract(isodow FROM seg.day)::integer-week_start+7,7);
        IF prior_week IS DISTINCT FROM week_of_segment THEN weekly_o:=0; weekly_x:=0; prior_week:=week_of_segment; END IF;
      END IF;
      ordinary:=least(seg.minutes,CASE WHEN c.daily IS NOT NULL THEN greatest(0,c.daily-daily_o) END,
        CASE WHEN c.weekly IS NOT NULL THEN greatest(0,c.weekly-weekly_o) END);
      extra:=seg.minutes-ordinary;
      dc:=CASE WHEN c.daily_cap IS NULL THEN 0 ELSE greatest(0,extra-greatest(0,c.daily_cap-daily_x)) END;
      wc:=CASE WHEN c.weekly_cap IS NULL THEN 0 ELSE greatest(0,extra-greatest(0,c.weekly_cap-weekly_x)) END;
      daily_o:=daily_o+ordinary; weekly_o:=weekly_o+ordinary; daily_x:=daily_x+extra; weekly_x:=weekly_x+extra;
      IF seg.day>=d THEN
        om:=om+ordinary; xm:=xm+extra;
        parts:=parts||jsonb_build_object('evidence',to_jsonb(seg),'ordinary',ordinary,'extra',extra,
          'overDailyCap',dc,'overWeeklyCap',wc,'flagged',greatest(dc,wc));
      END IF;
    END LOOP;
    IF c.ends<d THEN CONTINUE; END IF;
    IF c.basis='hourly' THEN
      IF om+xm=0 THEN issues:=array_append(issues,'No approved payable minutes for hourly assignment'); END IF;
      earned:=c.rate*(om+xm*c.multiplier)/60;
    ELSE
      IF xm>0 THEN issues:=array_append(issues,'Fixed salary overtime requires a separate approved valuation'); END IF;
      earned:=c.rate*(least(last_day,c.ends)-greatest(d,c.starts)+1)/7;
    END IF;
    g:=round(earned,2); w:=round(g*c.withholding_pct/100,2); k:=round(g*c.contribution_pct/100,2);
    gross:=gross+g; held:=held+w; contribution:=contribution+k;
    lines:=lines||jsonb_build_object('contract',to_jsonb(c)-'reason'-'actor','ordinaryMinutes',om,'extraMinutes',xm,
      'gross',g,'withholding',w,'contribution',k,'segments',parts);
  END LOOP;
  IF EXISTS(SELECT FROM public.attendance_employees emp WHERE emp.site_id=s AND emp.id=e
    AND NOT emp.employment_active AND emp.last_employment_day IS NULL) THEN
    issues:=array_append(issues,'Confirm employment and last employment day with HR');
  END IF;
  IF lines='[]' THEN issues:=array_append(issues,'Missing effective contract'); END IF;
  RETURN jsonb_build_object('employee',e,'name',(SELECT display_name FROM public.attendance_employees WHERE site_id=s AND id=e),
    'lines',lines,'issues',issues,'gross',gross,'withholding',held,'contribution',contribution,'net',gross-held);
END $$;

-- Extension point for independently authorized dated earnings, prior to hashing.
CREATE FUNCTION attendance_private.pay_period_supplements(s uuid,e uuid,d date,last_day date,statement jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$ SELECT statement $$;

CREATE FUNCTION attendance_private.pay_period_snapshot(s uuid,d date,last_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
DECLARE cal attendance_private.pay_calendars; people jsonb; gross numeric; withheld numeric; contribution numeric;
  blocked boolean; lo timestamptz; hi timestamptz;
BEGIN
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=s;
  IF d IS NULL OR last_day IS NULL OR NOT isfinite(d) OR NOT isfinite(last_day)
    OR d<date '0001-01-01' OR last_day<d OR last_day>=(statement_timestamp() AT TIME ZONE cal.zone)::date THEN
    RAISE EXCEPTION 'Select a completed payroll period';
  END IF;
  IF last_day-d>=366 THEN RAISE EXCEPTION 'Payroll periods cannot exceed 366 days'; END IF;
  lo:=d::timestamp AT TIME ZONE cal.zone; hi:=(last_day+1)::timestamp AT TIME ZONE cal.zone;
  WITH candidates AS (
    SELECT employee_id FROM attendance_private.pay_terms WHERE site_id=s AND starts<=last_day AND ends>=d UNION
    SELECT a.employee_id FROM public.attendance_timesheet_approvals a JOIN public.attendance_timesheet_intervals i
      ON i.approval_id=a.id WHERE a.site_id=s AND i.start_at<hi AND i.end_at>lo UNION
    SELECT employee_id FROM public.attendance_punches WHERE site_id=s AND recorded_at>=lo AND recorded_at<hi UNION
    SELECT employee_id FROM public.attendance_corrections WHERE site_id=s AND status IN ('approved','pending') AND
      (proposed_at>=lo AND proposed_at<hi OR status='pending' AND original_at>=lo AND original_at<hi) UNION
    SELECT id FROM public.attendance_employees WHERE site_id=s AND created_at<hi AND
      (employment_active OR last_employment_day>=d OR enrollment_state='deactivated' AND last_employment_day IS NULL)
  ), slips AS MATERIALIZED (
    SELECT attendance_private.pay_period_supplements(s,employee_id,d,last_day,
      attendance_private.pay_period_statement(s,employee_id,d,last_day,cal.zone,cal.week_start)) b FROM candidates
  ) SELECT coalesce(jsonb_agg(b ORDER BY b->>'employee'),'[]'),coalesce(sum((b->>'gross')::numeric),0),
      coalesce(sum((b->>'withholding')::numeric),0),coalesce(sum((b->>'contribution')::numeric),0),
      coalesce(bool_or(jsonb_array_length(b->'issues')>0),true)
    INTO people,gross,withheld,contribution,blocked FROM slips;
  RETURN jsonb_build_object('employer',cal.employer,'currency',cal.currency,'zone',cal.zone,'periodStart',d,
    'periodEnd',last_day,'payDate',last_day+cal.pay_lag,'employees',people,'gross',gross,'withholding',withheld,
    'contribution',contribution,'net',gross-withheld,'blocked',blocked);
END $$;

CREATE FUNCTION attendance_private.pay_next_start(s uuid) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT max((snapshot->>'periodEnd')::date)+1 FROM attendance_private.pay_runs WHERE site_id=s AND state='closed'
$$;

CREATE FUNCTION public.payroll_period_context(p_site uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE z text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT zone INTO STRICT z FROM attendance_private.pay_calendars WHERE site_id=p_site;
  RETURN jsonb_build_object('nextStart',attendance_private.pay_next_start(p_site),
    'latestEnd',(statement_timestamp() AT TIME ZONE z)::date-1);
END $$;

CREATE FUNCTION public.payroll_review_period(p_site uuid,p_start date,p_end date,p_close_revision text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE r attendance_private.pay_runs; next_start date; b jsonb; rev text;
BEGIN
  -- Serialize date selection, input changes, recomputation, and release with the
  -- original site lock. No client-supplied earnings, timezone, or default start.
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO r FROM attendance_private.pay_runs WHERE site_id=p_site AND period_start=p_start;
  IF r.state='closed' THEN
    IF p_end IS NULL OR p_end IS DISTINCT FROM (r.snapshot->>'periodEnd')::date THEN
      RAISE EXCEPTION 'Requested range does not match the closed period';
    END IF;
    IF p_close_revision IS NOT NULL AND p_close_revision<>r.revision THEN RAISE EXCEPTION 'Closed with different revision'; END IF;
  ELSE
    next_start:=attendance_private.pay_next_start(p_site);
    IF next_start IS NOT NULL AND p_start IS DISTINCT FROM next_start THEN
      RAISE EXCEPTION 'Period must start the day after the latest closed period';
    END IF;
    b:=attendance_private.pay_period_snapshot(p_site,p_start,p_end);
    rev:=encode(sha256(convert_to(b::text,'UTF8')),'hex');
    IF p_close_revision IS NOT NULL AND (p_close_revision IS DISTINCT FROM r.revision
      OR p_close_revision<>rev OR (b->>'blocked')::boolean) THEN
      RAISE EXCEPTION 'Review blocked or changed';
    END IF;
    INSERT INTO attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot,closed_at,closed_by)
      VALUES(p_site,p_start,b->>'currency',CASE WHEN p_close_revision IS NULL THEN 'draft' ELSE 'closed' END,rev,b,
        CASE WHEN p_close_revision IS NOT NULL THEN clock_timestamp() END,CASE WHEN p_close_revision IS NOT NULL THEN auth.uid() END)
      ON CONFLICT(site_id,period_start) DO UPDATE SET state=excluded.state,revision=excluded.revision,
        snapshot=excluded.snapshot,closed_at=excluded.closed_at,closed_by=excluded.closed_by
      RETURNING * INTO r;
    IF r.state='closed' THEN
      INSERT INTO attendance_private.pay_slips(site_id,run_id,employee_id,recipient,body)
        SELECT p_site,r.id,e.id,e.user_id,(b-'employees'-'blocked')||x FROM jsonb_array_elements(b->'employees') x
        JOIN public.attendance_employees e ON e.site_id=p_site AND e.id=(x->>'employee')::uuid;
    END IF;
  END IF;
  RETURN jsonb_build_object('run',r.id,'state',r.state,'revision',r.revision,'snapshot',r.snapshot,'remittances',
    (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.paid_on,m.id),'[]') FROM attendance_private.pay_remittances m
     WHERE m.site_id=p_site AND m.run_id=r.id));
END $$;

REVOKE ALL ON FUNCTION attendance_private.pay_period_segments(uuid,uuid,date,date,text),
  attendance_private.pay_period_statement(uuid,uuid,date,date,text,integer),
  attendance_private.pay_period_supplements(uuid,uuid,date,date,jsonb),
  attendance_private.pay_period_snapshot(uuid,date,date),attendance_private.pay_next_start(uuid),
  public.payroll_period_context(uuid),public.payroll_review_period(uuid,date,date,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_period_context(uuid),public.payroll_review_period(uuid,date,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;