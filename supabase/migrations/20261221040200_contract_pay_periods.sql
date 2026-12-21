BEGIN;
SET LOCAL lock_timeout='5s';

-- Only the next unpaid interval per employee is eligible. Do not expand years
-- of historical dates, or use another employee's latest close as the cursor.
CREATE TYPE attendance_private.contract_period AS (first_day date,last_day date,pay_day date,cadence text,terms uuid[],group_key text);
CREATE FUNCTION attendance_private.contract_periods(s uuid) RETURNS SETOF attendance_private.contract_period
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH paid AS (
    SELECT ps.employee_id,max((r.snapshot->>'periodEnd')::date)+1 AS next_day
    FROM attendance_private.pay_runs r JOIN attendance_private.pay_slips ps ON (ps.site_id,ps.run_id)=(r.site_id,r.id)
    WHERE r.site_id=s AND r.state='closed' GROUP BY ps.employee_id
  ), legacy AS (
    SELECT max((snapshot->>'periodEnd')::date)+1 AS next_day FROM attendance_private.pay_runs
    WHERE site_id=s AND state='closed' AND schedule_key=''
  ), upcoming AS (
    SELECT DISTINCT ON (c.employee_id) c.id,c.employee_id,c.frequency,c.ends,c.pay_lag,
      greatest(c.starts,p.next_day,l.next_day) AS d,
      c.starts-mod(extract(isodow FROM c.starts)::integer-c.work_week+7,7) AS anchor
    FROM attendance_private.pay_terms c CROSS JOIN legacy l LEFT JOIN paid p USING(employee_id)
    WHERE c.site_id=s AND c.ends>=greatest(c.starts,p.next_day,l.next_day)
    ORDER BY c.employee_id,c.starts,c.id
  ), periods AS (
    SELECT u.*,least(u.ends,CASE frequency
      WHEN 'weekly' THEN d+6-mod(d-anchor,7)
      WHEN 'biweekly' THEN d+13-mod(d-anchor,14)
      WHEN 'semimonthly' THEN CASE WHEN extract(day FROM d)<=15 THEN date_trunc('month',d::timestamp)::date+14
        ELSE (date_trunc('month',d::timestamp)+interval '1 month')::date-1 END
      ELSE (date_trunc('month',d::timestamp)+interval '1 month')::date-1 END) AS finish
    FROM upcoming u
  ), groups AS (
    SELECT d,finish,finish+pay_lag AS payday,frequency,array_agg(id ORDER BY employee_id) AS ids
    FROM periods WHERE finish < (statement_timestamp() AT TIME ZONE (SELECT zone FROM attendance_private.pay_calendars WHERE site_id=s))::date
    GROUP BY d,finish,pay_lag,frequency
  ) SELECT d,finish,payday,frequency,ids,
    encode(sha256(convert_to(jsonb_build_array(d,finish,payday,frequency,ids)::text,'UTF8')),'hex') FROM groups
$$;

-- Cumulative differences conserve cents across cuts, including odd-cent
-- monthly salaries. The two halves use equal weights, not equal day counts.
CREATE FUNCTION attendance_private.fixed_pay(c attendance_private.pay_terms,d date,last_day date) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE cursor_day date:=d; month_day date; next_month date; until_day date; amount numeric:=0;
  before_days integer; after_days integer; month_days integer; half integer;
BEGIN
  IF c.rate_unit='weekly' THEN
    RETURN round(c.rate*(last_day-c.starts+1)/7,2)-round(c.rate*(d-c.starts)/7,2);
  END IF;
  WHILE cursor_day<=last_day LOOP
    month_day:=date_trunc('month',cursor_day::timestamp)::date;
    next_month:=(month_day+interval '1 month')::date;
    until_day:=least(last_day+1,next_month);
    before_days:=cursor_day-month_day; after_days:=until_day-month_day; month_days:=next_month-month_day;
    IF c.frequency='semimonthly' THEN
      half:=CASE WHEN before_days<15 THEN 0 ELSE 1 END;
      month_days:=CASE WHEN half=0 THEN 15 ELSE month_days-15 END;
      before_days:=before_days-15*half+month_days*half;
      after_days:=after_days-15*half+month_days*half;
      month_days:=month_days*2;
    END IF;
    amount:=amount+round(c.rate*after_days/month_days,2)-round(c.rate*before_days/month_days,2);
    cursor_day:=until_day;
  END LOOP;
  RETURN amount;
END $$;

CREATE FUNCTION attendance_private.contract_statement(c attendance_private.pay_terms,d date,last_day date,z text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE statement jsonb; gross numeric; held numeric; contribution numeric; emp public.attendance_employees;
  evidence jsonb:='[]'; tracked integer:=0;
BEGIN
  -- Legacy fixed terms retain their published attendance/overtime checks.
  IF c.basis='hourly' OR EXISTS(SELECT FROM attendance_private.pay_contracts WHERE id=c.id AND rate_unit IS NULL) THEN
    statement:=attendance_private.pay_period_statement(c.site_id,c.employee_id,d,last_day,z,c.work_week);
  ELSE
    SELECT * INTO STRICT emp FROM public.attendance_employees WHERE site_id=c.site_id AND id=c.employee_id;
    gross:=attendance_private.fixed_pay(c,d,last_day);
    held:=round(gross*c.withholding_pct/100,2); contribution:=round(gross*c.contribution_pct/100,2);
    -- Attendance tracking on fixed contracts is informational, never a deduction.
    IF c.attendance_required THEN
      SELECT coalesce(sum(seg.minutes),0),coalesce(jsonb_agg(jsonb_build_object('evidence',to_jsonb(seg),
        'ordinary',seg.minutes,'extra',0,'overDailyCap',0,'overWeeklyCap',0,'flagged',0)
        ORDER BY seg.start_at,seg.interval_id),'[]') INTO tracked,evidence
      FROM attendance_private.pay_period_segments(c.site_id,c.employee_id,d,last_day,z) seg;
    END IF;
    statement:=jsonb_build_object('employee',c.employee_id,'name',emp.display_name,
      'issues',CASE WHEN NOT emp.employment_active AND emp.last_employment_day IS NULL THEN
        jsonb_build_array('Confirm employment and last employment day with HR') ELSE '[]'::jsonb END,
      'gross',gross,'withholding',held,'contribution',contribution,'net',gross-held,
      'lines',jsonb_build_array(jsonb_build_object('contract',to_jsonb(c)-'reason'-'actor','ordinaryMinutes',tracked,'extraMinutes',0,
        'gross',gross,'withholding',held,'contribution',contribution,'segments',evidence)));
  END IF;
  RETURN attendance_private.pay_period_supplements(c.site_id,c.employee_id,d,last_day,statement);
END $$;

CREATE FUNCTION attendance_private.contract_snapshot(s uuid,period attendance_private.contract_period) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars; people jsonb; gross numeric; held numeric; contribution numeric; blocked boolean;
BEGIN
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=s;
  WITH statements AS MATERIALIZED (
    SELECT attendance_private.contract_statement(c,period.first_day,period.last_day,cal.zone) b
    FROM attendance_private.pay_terms c WHERE c.site_id=s AND c.id=ANY(period.terms)
  ) SELECT jsonb_agg(b ORDER BY b->>'employee'),sum((b->>'gross')::numeric),sum((b->>'withholding')::numeric),
      sum((b->>'contribution')::numeric),bool_or(jsonb_array_length(b->'issues')>0)
    INTO people,gross,held,contribution,blocked FROM statements;
  IF people IS NULL OR jsonb_array_length(people)<>cardinality(period.terms) THEN RAISE EXCEPTION 'Missing payroll terms'; END IF;
  RETURN jsonb_build_object('employer',cal.employer,'currency',cal.currency,'zone',cal.zone,'periodStart',period.first_day,
    'periodEnd',period.last_day,'payDate',period.pay_day,'frequency',period.cadence,'employees',people,'gross',gross,
    'withholding',held,'contribution',contribution,'net',gross-held,'blocked',blocked);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_period_context(p_site uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars;
BEGIN
  cal:=attendance_private.ensure_calendar(p_site);
  IF cal.site_id IS NULL THEN RAISE EXCEPTION 'Check company settings'; END IF;
  RETURN jsonb_build_object('nextStart',NULL,'latestEnd',(statement_timestamp() AT TIME ZONE cal.zone)::date-1,
    'periods',(SELECT coalesce(jsonb_agg(jsonb_build_object('start',first_day,'end',last_day,'payDate',pay_day,
      'frequency',cadence,'scheduleKey',group_key,'employeeCount',cardinality(terms)) ORDER BY pay_day,first_day,group_key),'[]')
      FROM attendance_private.contract_periods(p_site)));
END $$;

-- An old client must not be able to close a site-wide period over a scheduled
-- run. Only frozen historical periods are addressable with an empty key.
DROP FUNCTION public.payroll_review(uuid,date,text);
DROP FUNCTION public.payroll_review_period(uuid,date,date,text);
CREATE FUNCTION public.payroll_review_period(p_site uuid,p_start date,p_end date,p_schedule_key text,p_close_revision text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE r attendance_private.pay_runs; period attendance_private.contract_period; b jsonb; rev text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  SELECT * INTO r FROM attendance_private.pay_runs
    WHERE site_id=p_site AND period_start=p_start AND schedule_key=p_schedule_key;
  IF r.state='closed' THEN
    IF p_end IS DISTINCT FROM (r.snapshot->>'periodEnd')::date OR (p_close_revision IS NOT NULL AND p_close_revision<>r.revision)
      THEN RAISE EXCEPTION 'Closed payroll does not match'; END IF;
  ELSE
    SELECT * INTO period FROM attendance_private.contract_periods(p_site)
      WHERE first_day=p_start AND last_day=p_end AND group_key=p_schedule_key;
    IF NOT FOUND THEN RAISE EXCEPTION 'Reload eligible contract periods'; END IF;
    b:=attendance_private.contract_snapshot(p_site,period);
    rev:=encode(sha256(convert_to(b::text,'UTF8')),'hex');
    IF p_close_revision IS NULL THEN
      INSERT INTO attendance_private.pay_runs(site_id,period_start,schedule_key,currency,state,revision,snapshot)
        VALUES(p_site,p_start,p_schedule_key,b->>'currency','draft',rev,b)
        ON CONFLICT(site_id,period_start,schedule_key) DO UPDATE SET revision=excluded.revision,snapshot=excluded.snapshot
        RETURNING * INTO r;
    ELSE
      IF r.state IS DISTINCT FROM 'draft' OR p_close_revision IS DISTINCT FROM r.revision OR p_close_revision<>rev
        OR (b->>'blocked')::boolean THEN RAISE EXCEPTION 'Review blocked or changed'; END IF;
      UPDATE attendance_private.pay_runs SET state='closed',closed_by=auth.uid(),closed_at=clock_timestamp()
        WHERE id=r.id AND state='draft' RETURNING * INTO STRICT r;
      INSERT INTO attendance_private.pay_slips(site_id,run_id,employee_id,recipient,body)
        SELECT p_site,r.id,e.id,e.user_id,(b-'employees'-'blocked')||x FROM jsonb_array_elements(b->'employees') x
        JOIN public.attendance_employees e ON e.site_id=p_site AND e.id=(x->>'employee')::uuid;
    END IF;
  END IF;
  RETURN jsonb_build_object('run',r.id,'state',r.state,'revision',r.revision,'snapshot',r.snapshot,'scheduleKey',r.schedule_key,
    'remittances',(SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.paid_on,m.id),'[]') FROM attendance_private.pay_remittances m
      WHERE m.site_id=p_site AND m.run_id=r.id));
END $$;

CREATE OR REPLACE FUNCTION public.payroll_run_history(p_site uuid,p_state text,p_offset integer,p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_state IS NULL OR p_state NOT IN ('all','draft','closed') OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000
    OR (p_from IS NULL)<>(p_to IS NULL) OR (p_from IS NOT NULL AND (NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_from>p_to))
    THEN RAISE EXCEPTION 'Invalid history query'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC,q."scheduleKey"),'[]') FROM (
    SELECT period_start AS period,state,currency,snapshot->'periodEnd' AS "periodEnd",snapshot->'payDate' AS "payDate",
      schedule_key AS "scheduleKey",snapshot->>'frequency' frequency,jsonb_array_length(snapshot->'employees') AS "employeeCount",
      snapshot->'gross' gross,snapshot->'net' net,snapshot->'withholding' withholding,snapshot->'contribution' contribution
    FROM attendance_private.pay_runs WHERE site_id=p_site AND (p_state='all' OR state=p_state)
      AND (state='closed' OR schedule_key IN (SELECT group_key FROM attendance_private.contract_periods(p_site)))
      AND (p_from IS NULL OR (snapshot->>'periodEnd')::date>=p_from) AND (p_to IS NULL OR period_start<=p_to)
    ORDER BY period_start DESC,schedule_key LIMIT 26 OFFSET p_offset) q);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_accounting_runs(p_site uuid,p_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_accounting_lock(p_site);
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC,q.id),'[]') FROM
    (SELECT id,period_start AS period,currency,snapshot->'gross' AS gross,snapshot->'periodEnd' AS "periodEnd",
      snapshot->'payDate' AS "payDate" FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed'
      ORDER BY period_start DESC,id LIMIT 25 OFFSET p_offset) q);
END $$;

DROP FUNCTION public.payroll_configure_cutoff(uuid,date,boolean);
CREATE FUNCTION public.payroll_configure_cutoff(p_site uuid,p_enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_enabled IS NULL OR (auth.jwt()->>'is_anonymous')::boolean IS TRUE THEN RAISE EXCEPTION 'Invalid authorization'; END IF;
  IF NOT p_enabled THEN UPDATE attendance_private.pay_cutoffs SET enabled=false WHERE site_id=p_site; RETURN; END IF;
  IF (attendance_private.ensure_calendar(p_site)).site_id IS NULL THEN RAISE EXCEPTION 'Check company settings'; END IF;
  INSERT INTO attendance_private.pay_cutoffs(site_id,authorized_by,next_period,enabled,by_contract)
    VALUES(p_site,auth.uid(),current_date,true,true) ON CONFLICT(site_id) DO UPDATE SET authorized_by=excluded.authorized_by,
      by_contract=true,enabled=true,last_attempt=NULL,last_result=NULL;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_process_cutoffs() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE cfg record; period attendance_private.contract_period; b jsonb; processed integer:=0; failed integer:=0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Worker required'; END IF;
  FOR cfg IN SELECT x.site_id,x.authorized_by FROM attendance_private.pay_cutoffs x JOIN public.sites s ON s.id=x.site_id
    WHERE x.enabled AND x.by_contract AND s.archived_at IS NULL AND s.user_id=x.authorized_by
      AND (x.last_result IS DISTINCT FROM 'review_required' OR x.last_attempt<now()-interval '1 hour')
    ORDER BY x.last_attempt NULLS FIRST,x.site_id LIMIT 10 FOR UPDATE OF s SKIP LOCKED
  LOOP
    IF NOT EXISTS(SELECT FROM attendance_private.pay_cutoffs x JOIN public.sites s ON s.id=x.site_id
      WHERE x.site_id=cfg.site_id AND x.enabled AND x.by_contract AND x.authorized_by=cfg.authorized_by
        AND s.archived_at IS NULL AND s.user_id=cfg.authorized_by) THEN CONTINUE; END IF;
    BEGIN
      SELECT * INTO period FROM attendance_private.contract_periods(cfg.site_id) c
        WHERE NOT EXISTS(SELECT FROM attendance_private.pay_runs r WHERE r.site_id=cfg.site_id
          AND r.period_start=c.first_day AND r.schedule_key=c.group_key)
        ORDER BY pay_day,first_day,group_key LIMIT 1;
      IF FOUND THEN
        b:=attendance_private.contract_snapshot(cfg.site_id,period);
        INSERT INTO attendance_private.pay_runs(site_id,period_start,schedule_key,currency,state,revision,snapshot)
          VALUES(cfg.site_id,period.first_day,period.group_key,b->>'currency','draft',encode(sha256(convert_to(b::text,'UTF8')),'hex'),b);
        processed:=processed+1;
      END IF;
      UPDATE attendance_private.pay_cutoffs SET last_attempt=clock_timestamp(),
        last_result=CASE WHEN period.group_key IS NULL THEN 'already_exists' ELSE 'draft' END WHERE site_id=cfg.site_id;
    EXCEPTION WHEN OTHERS THEN
      UPDATE attendance_private.pay_cutoffs SET last_attempt=clock_timestamp(),last_result='review_required' WHERE site_id=cfg.site_id;
      failed:=failed+1;
    END;
  END LOOP;
  RETURN jsonb_build_object('processed',processed,'failed',failed);
END $$;

REVOKE ALL ON FUNCTION attendance_private.contract_periods(uuid),attendance_private.fixed_pay(attendance_private.pay_terms,date,date),
  attendance_private.contract_statement(attendance_private.pay_terms,date,date,text),
  attendance_private.contract_snapshot(uuid,attendance_private.contract_period),public.payroll_process_cutoffs(),
  public.payroll_configure_cutoff(uuid,boolean),public.payroll_review_period(uuid,date,date,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_configure_cutoff(uuid,boolean),public.payroll_review_period(uuid,date,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.payroll_process_cutoffs() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;