BEGIN;
SET LOCAL lock_timeout='5s';
-- Internal, two-decimal, single-employer weekly payroll. No statutory defaults.
CREATE TABLE attendance_private.pay_calendars (
  site_id uuid PRIMARY KEY REFERENCES public.sites, employer text NOT NULL CHECK(length(btrim(employer)) BETWEEN 1 AND 120),
  currency text NOT NULL CHECK(currency IN ('USD','EUR','GBP','CAD','MXN','AUD')), zone text NOT NULL,
  week_start integer NOT NULL CHECK(week_start BETWEEN 1 AND 7), pay_lag integer NOT NULL CHECK(pay_lag BETWEEN 0 AND 31), actor uuid NOT NULL
);
CREATE TABLE attendance_private.pay_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES attendance_private.pay_calendars,
  employee_id uuid NOT NULL, starts date NOT NULL, ends date NOT NULL CHECK(ends>=starts AND isfinite(ends) AND isfinite(starts)),
  contract_type text NOT NULL CHECK(length(btrim(contract_type)) BETWEEN 1 AND 80),
  basis text NOT NULL CHECK(basis IN ('hourly','fixed')), rate numeric NOT NULL CHECK(rate>0 AND rate<=10000000 AND scale(rate)<=4),
  multiplier numeric NOT NULL CHECK(multiplier BETWEEN 1 AND 10 AND scale(multiplier)<=4),
  daily integer CHECK(daily BETWEEN 0 AND 1500), weekly integer CHECK(weekly BETWEEN 0 AND 10080),
  daily_cap integer CHECK(daily_cap BETWEEN 0 AND 1500), weekly_cap integer CHECK(weekly_cap BETWEEN 0 AND 10080),
  withholding_pct numeric NOT NULL CHECK(withholding_pct BETWEEN 0 AND 100 AND scale(withholding_pct)<=4),
  contribution_pct numeric NOT NULL CHECK(contribution_pct BETWEEN 0 AND 100 AND scale(contribution_pct)<=4),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 200), actor uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
CREATE INDEX pay_contract_dates ON attendance_private.pay_contracts(site_id,employee_id,starts,ends);
-- Keep published terms intact. An audited early end allows a replacement from the next day.
CREATE TABLE attendance_private.pay_contract_ends (
  contract_id uuid PRIMARY KEY REFERENCES attendance_private.pay_contracts, ends date NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 200),actor uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE VIEW attendance_private.pay_terms AS SELECT c.id,c.site_id,c.employee_id,c.starts,coalesce(n.ends,c.ends) ends,
  c.contract_type,c.basis,c.rate,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,c.reason,c.actor,c.created_at
  FROM attendance_private.pay_contracts c LEFT JOIN attendance_private.pay_contract_ends n ON n.contract_id=c.id;
REVOKE ALL ON attendance_private.pay_terms FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE attendance_private.pay_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES attendance_private.pay_calendars,
  period_start date NOT NULL,currency text NOT NULL,state text NOT NULL CHECK(state IN ('draft','closed')),
  revision text NOT NULL,snapshot jsonb NOT NULL,closed_at timestamptz,closed_by uuid,UNIQUE(site_id,period_start), UNIQUE(site_id,id)
);
CREATE TABLE attendance_private.pay_slips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid NOT NULL,run_id uuid NOT NULL,employee_id uuid NOT NULL,recipient uuid,body jsonb NOT NULL,
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),FOREIGN KEY(site_id,run_id) REFERENCES attendance_private.pay_runs(site_id,id),UNIQUE(run_id,employee_id)
);
CREATE INDEX pay_slips_employee ON attendance_private.pay_slips(employee_id);
CREATE TABLE attendance_private.pay_remittances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL,run_id uuid NOT NULL,employee_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('wages','withholding','contribution')), amount numeric NOT NULL CHECK(amount>0 AND amount<1e14 AND scale(amount)<=2),
  paid_on date NOT NULL,reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 120),actor uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(site_id,run_id) REFERENCES attendance_private.pay_runs(site_id,id), FOREIGN KEY(run_id,employee_id) REFERENCES attendance_private.pay_slips(run_id,employee_id),
  UNIQUE(run_id,employee_id,kind,reference)
);
CREATE FUNCTION attendance_private.pay_lock(s uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.lock_site(s,true);
  IF public.current_user_site_role(s) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
END $$;
CREATE FUNCTION public.payroll_calendar(p_site uuid,p_employer text,p_currency text,p_zone text,p_week integer,p_lag integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF NOT EXISTS(SELECT FROM pg_catalog.pg_timezone_names WHERE name=p_zone) THEN RAISE EXCEPTION 'Unknown time zone'; END IF;
  INSERT INTO attendance_private.pay_calendars VALUES(p_site,btrim(p_employer),p_currency,p_zone,p_week,p_lag,auth.uid());
END $$;
CREATE FUNCTION public.payroll_assign(p_site uuid,p_employee uuid,p_starts date,p_ends date,p_basis text,p_rate numeric,p_multiplier numeric,
  p_daily integer,p_weekly integer,p_daily_cap integer,p_weekly_cap integer,p_withholding numeric,p_contribution numeric,p_reason text,p_type text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  p_ends:=coalesce(p_ends,date '9999-12-31');
  IF EXISTS(SELECT FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=p_employee AND starts<=p_ends AND ends>=p_starts)
    OR EXISTS(SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed' AND period_start<=p_ends AND period_start+6>=p_starts)
    THEN RAISE EXCEPTION 'Overlapping contract or closed period'; END IF;
  INSERT INTO attendance_private.pay_contracts(site_id,employee_id,starts,ends,basis,rate,multiplier,daily,weekly,daily_cap,weekly_cap,withholding_pct,contribution_pct,reason,actor,contract_type)
    VALUES(p_site,p_employee,p_starts,p_ends,p_basis,p_rate,p_multiplier,p_daily,p_weekly,p_daily_cap,p_weekly_cap,p_withholding,p_contribution,btrim(p_reason),auth.uid(),btrim(p_type)) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.payroll_end_contract(p_site uuid,p_contract uuid,p_end date,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT c FROM attendance_private.pay_terms WHERE id=p_contract AND site_id=p_site;
  IF p_end IS NULL OR p_end<c.starts OR p_end>=c.ends OR EXISTS(SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed'
    AND period_start<=c.ends AND period_start+6>p_end) THEN RAISE EXCEPTION 'Invalid change or closed period'; END IF;
  INSERT INTO attendance_private.pay_contract_ends VALUES(c.id,p_end,btrim(p_reason),auth.uid(),clock_timestamp());
END $$;
-- Split exact instants at contract-local midnight. Differences of cumulative rounded
-- offsets conserve the approved interval's rounded minutes, including on DST days.
CREATE FUNCTION attendance_private.pay_segments(s uuid,e uuid,d date,z text)
RETURNS TABLE(day date,interval_id uuid,approval_id uuid,branch uuid,source_in uuid,source_out uuid,correction_in uuid,correction_out uuid,
  start_at timestamptz,end_at timestamptz,minutes integer)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT d+n,i.id,a.id,a.location_id,i.start_source_id,i.end_source_id,i.start_correction_id,i.end_correction_id,
    greatest(i.start_at,t.lo),least(i.end_at,t.hi),
    (round(extract(epoch FROM least(i.end_at,t.hi)-i.start_at)/60)-round(extract(epoch FROM greatest(i.start_at,t.lo)-i.start_at)/60))::integer
  FROM generate_series(0,6) n CROSS JOIN LATERAL (SELECT (d+n)::timestamp AT TIME ZONE z lo,(d+n+1)::timestamp AT TIME ZONE z hi) t
  JOIN public.attendance_timesheet_intervals i ON i.start_at<t.hi AND i.end_at>t.lo
  JOIN public.attendance_timesheet_approvals a ON a.id=i.approval_id AND a.site_id=s AND a.employee_id=e
  ORDER BY d+n,i.start_at,i.id
$$;
CREATE FUNCTION attendance_private.pay_statement(s uuid,e uuid,d date,z text) RETURNS jsonb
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
  IF NOT EXISTS(SELECT FROM public.attendance_employees WHERE id=e AND employment_active) AND EXISTS
    (SELECT FROM attendance_private.pay_terms WHERE employee_id=e AND starts<d+7 AND ends=date '9999-12-31')
    THEN issues:=array_append(issues,'Confirm final contract date for inactive employee'); END IF;
  IF lines='[]' THEN issues:=array_append(issues,'Missing effective contract'); END IF;
  RETURN jsonb_build_object('employee',e,'name',(SELECT display_name FROM public.attendance_employees WHERE id=e),'lines',lines,'issues',issues,
    'gross',gross,'withholding',held,'contribution',contribution,'net',gross-held);
END $$;
CREATE FUNCTION attendance_private.pay_snapshot(s uuid,d date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $$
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
    SELECT employee_id FROM public.attendance_corrections WHERE site_id=s AND status<>'rejected' AND proposed_at>=lo AND proposed_at<hi UNION
    SELECT id FROM public.attendance_employees WHERE site_id=s AND employment_active AND created_at<hi
  ), slips AS MATERIALIZED (SELECT attendance_private.pay_statement(s,employee_id,d,cal.zone) b FROM candidates)
  SELECT coalesce(jsonb_agg(b ORDER BY b->>'employee'),'[]'),coalesce(sum((b->>'gross')::numeric),0),coalesce(sum((b->>'withholding')::numeric),0),
    coalesce(sum((b->>'contribution')::numeric),0),coalesce(bool_or(jsonb_array_length(b->'issues')>0),true) INTO people,gross,withheld,contribution,blocked FROM slips;
  RETURN jsonb_build_object('employer',cal.employer,'currency',cal.currency,'zone',cal.zone,'periodStart',d,'periodEnd',d+6,'payDate',d+6+cal.pay_lag,
    'employees',people,'gross',gross,'withholding',withheld,'contribution',contribution,'net',gross-withheld,'blocked',blocked);
END $$;
CREATE FUNCTION public.payroll_setup(p_site uuid,p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  RETURN jsonb_build_object('calendar',(SELECT to_jsonb(c)-'actor' FROM attendance_private.pay_calendars c WHERE site_id=p_site),
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]') FROM (SELECT e.id,e.display_name name,
      (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.starts DESC),'[]') FROM (SELECT id,starts,ends,contract_type,basis,rate,daily,weekly,daily_cap,weekly_cap,multiplier,withholding_pct,contribution_pct
        FROM attendance_private.pay_terms WHERE employee_id=e.id ORDER BY starts DESC LIMIT 8) v) assignments
      FROM public.attendance_employees e WHERE site_id=p_site ORDER BY e.display_name,e.id LIMIT 50 OFFSET p_offset) q));
END $$;
CREATE FUNCTION public.payroll_review(p_site uuid,p_start date,p_close_revision text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r attendance_private.pay_runs;b jsonb;rev text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO r FROM attendance_private.pay_runs WHERE site_id=p_site AND period_start=p_start;
  IF r.state='closed' THEN
    IF p_close_revision IS NOT NULL AND p_close_revision<>r.revision THEN RAISE EXCEPTION 'Closed with different revision'; END IF;
  ELSE
    b:=attendance_private.pay_snapshot(p_site,p_start);rev:=encode(sha256(convert_to(b::text,'UTF8')),'hex');
    IF p_close_revision IS NOT NULL AND (p_close_revision IS DISTINCT FROM r.revision OR p_close_revision<>rev OR (b->>'blocked')::boolean)
      THEN RAISE EXCEPTION 'Review blocked or changed'; END IF;
    INSERT INTO attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot,closed_at,closed_by)
      VALUES(p_site,p_start,b->>'currency',CASE WHEN p_close_revision IS NULL THEN 'draft' ELSE 'closed' END,rev,b,
        CASE WHEN p_close_revision IS NOT NULL THEN clock_timestamp() END,CASE WHEN p_close_revision IS NOT NULL THEN auth.uid() END)
      ON CONFLICT(site_id,period_start) DO UPDATE SET state=excluded.state,revision=excluded.revision,snapshot=excluded.snapshot,closed_at=excluded.closed_at,closed_by=excluded.closed_by
      RETURNING * INTO r;
    IF r.state='closed' THEN
      INSERT INTO attendance_private.pay_slips(site_id,run_id,employee_id,recipient,body)
        SELECT p_site,r.id,(x->>'employee')::uuid,(SELECT user_id FROM public.attendance_employees WHERE id=(x->>'employee')::uuid),(b-'employees'-'blocked')||x FROM jsonb_array_elements(b->'employees') x;
    END IF;
  END IF;
  RETURN jsonb_build_object('run',r.id,'state',r.state,'revision',r.revision,'snapshot',r.snapshot,'remittances',
    (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.paid_on,m.id),'[]') FROM attendance_private.pay_remittances m WHERE run_id=r.id));
END $$;
CREATE FUNCTION public.payroll_remit(p_site uuid,p_run uuid,p_employee uuid,p_kind text,p_amount numeric,p_paid date,p_reference text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb;m attendance_private.pay_remittances;used numeric;r attendance_private.pay_runs;z text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT r FROM attendance_private.pay_runs WHERE id=p_run AND site_id=p_site AND state='closed';
  SELECT body INTO STRICT b FROM attendance_private.pay_slips WHERE site_id=p_site AND run_id=p_run AND employee_id=p_employee;
  IF p_kind IS NULL OR p_kind NOT IN ('wages','withholding','contribution') OR p_amount IS NULL OR p_amount<=0 OR p_amount>=1e14 OR scale(p_amount)>2 OR
      p_paid IS NULL OR p_paid<r.period_start+6 OR p_paid>(now() AT TIME ZONE (b->>'zone'))::date THEN RAISE EXCEPTION 'Invalid payment evidence'; END IF;
  SELECT * INTO m FROM attendance_private.pay_remittances WHERE run_id=p_run AND employee_id=p_employee AND kind=p_kind AND reference=btrim(p_reference);
  IF FOUND THEN
    IF (m.amount,m.paid_on) IS DISTINCT FROM (p_amount,p_paid) THEN RAISE EXCEPTION 'Conflicting payment evidence'; END IF;
    RETURN m.id;
  END IF;
  SELECT coalesce(sum(amount),0) INTO used FROM attendance_private.pay_remittances WHERE run_id=p_run AND employee_id=p_employee AND kind=p_kind;
  IF used+p_amount>(b->>(CASE WHEN p_kind='wages' THEN 'net' ELSE p_kind END))::numeric THEN RAISE EXCEPTION 'Amount exceeds outstanding balance'; END IF;
  INSERT INTO attendance_private.pay_remittances(site_id,run_id,employee_id,kind,amount,paid_on,reference,actor)
    VALUES(p_site,p_run,p_employee,p_kind,p_amount,p_paid,btrim(p_reference),auth.uid()) RETURNING id INTO m.id;
  RETURN m.id;
END $$;
-- Self-service has no admin override. Never expose another worker's items, even via a guessed UUID.
CREATE FUNCTION public.payroll_my_slips(p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC,q.id),'[]') FROM (SELECT p.id,p.body->>'employer' employer,p.body->>'periodStart' period
    FROM attendance_private.pay_slips p JOIN public.attendance_employees e ON p.employee_id=e.id
    JOIN auth.users u ON u.id=e.user_id AND u.deleted_at IS NULL AND NOT u.is_anonymous WHERE u.id=auth.uid() AND (p.recipient IS NULL OR p.recipient=u.id)
    ORDER BY period DESC,p.id LIMIT 50 OFFSET least(greatest(p_offset,0),100000)) q
$$;
CREATE FUNCTION public.payroll_my_slip(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('id',p.id,'statement',(p.body-'lines')||jsonb_build_object('lines',
    (SELECT jsonb_agg((v.line-'segments') ORDER BY v.n) FROM jsonb_array_elements(p.body->'lines') WITH ORDINALITY v(line,n)) ))
    FROM attendance_private.pay_slips p
    JOIN public.attendance_employees e ON p.employee_id=e.id JOIN auth.users u ON u.id=e.user_id AND u.deleted_at IS NULL AND NOT u.is_anonymous
    WHERE p.id=p_id AND u.id=auth.uid() AND (p.recipient IS NULL OR p.recipient=u.id)
$$;
CREATE FUNCTION attendance_private.pay_frozen() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='pay_runs' THEN IF OLD.state='draft' AND TG_OP='UPDATE' THEN RETURN NEW; END IF; END IF;
  RAISE EXCEPTION 'Immutable payroll record';
END $$;
DO $$DECLARE t text;f regprocedure;BEGIN
  FOREACH t IN ARRAY ARRAY['pay_calendars','pay_contracts','pay_contract_ends','pay_runs','pay_slips','pay_remittances'] LOOP
    EXECUTE format('CREATE TRIGGER pay_frozen BEFORE UPDATE OR DELETE ON attendance_private.%I FOR EACH ROW EXECUTE FUNCTION attendance_private.pay_frozen()',t);
    EXECUTE format('ALTER TABLE attendance_private.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON attendance_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
     AND p.proname IN ('payroll_setup','payroll_calendar','payroll_assign','payroll_end_contract','payroll_review','payroll_remit','payroll_my_slips','payroll_my_slip') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION attendance_private.pay_lock(uuid),attendance_private.pay_segments(uuid,uuid,date,text),
  attendance_private.pay_statement(uuid,uuid,date,text),attendance_private.pay_snapshot(uuid,date),attendance_private.pay_frozen()
  FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
