BEGIN;
SET LOCAL lock_timeout = '5s';

-- All historic weekly snapshots already store their inclusive period end. New
-- writes must carry a finite end; a missing end must never bypass a freeze.
ALTER TABLE attendance_private.pay_runs ADD CONSTRAINT payroll_snapshot_period_end CHECK (
  (snapshot->>'periodEnd') IS NOT NULL AND isfinite((snapshot->>'periodEnd')::date)
  AND (snapshot->>'periodEnd')::date >= period_start
);

-- Keep the private view identity/ACL for correction, late-approval and manual
-- punch consumers. Convert the two civil midnights independently across DST.
CREATE OR REPLACE VIEW attendance_private.closed_weeks AS
SELECT site_id,id AS run_id,period_start,
  period_start::timestamp AT TIME ZONE (snapshot->>'zone') AS lo,
  (((snapshot->>'periodEnd')::date + 1)::timestamp AT TIME ZONE (snapshot->>'zone')) AS hi
FROM attendance_private.pay_runs WHERE state='closed';

CREATE OR REPLACE FUNCTION public.payroll_assign(p_site uuid,p_employee uuid,p_starts date,p_ends date,p_basis text,p_rate numeric,p_multiplier numeric,
  p_daily integer,p_weekly integer,p_daily_cap integer,p_weekly_cap integer,p_withholding numeric,p_contribution numeric,p_reason text,p_type text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  p_ends:=coalesce(p_ends,date '9999-12-31');
  IF EXISTS(SELECT FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=p_employee AND starts<=p_ends AND ends>=p_starts)
    OR EXISTS(SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed' AND period_start<=p_ends AND (snapshot->>'periodEnd')::date>=p_starts)
    THEN RAISE EXCEPTION 'Overlapping contract or closed period'; END IF;
  INSERT INTO attendance_private.pay_contracts(site_id,employee_id,starts,ends,basis,rate,multiplier,daily,weekly,daily_cap,weekly_cap,withholding_pct,contribution_pct,reason,actor,contract_type)
    VALUES(p_site,p_employee,p_starts,p_ends,p_basis,p_rate,p_multiplier,p_daily,p_weekly,p_daily_cap,p_weekly_cap,p_withholding,p_contribution,btrim(p_reason),auth.uid(),btrim(p_type)) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_end_contract(p_site uuid,p_contract uuid,p_end date,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_terms;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT c FROM attendance_private.pay_terms WHERE id=p_contract AND site_id=p_site;
  IF p_end IS NULL OR p_end<c.starts OR p_end>=c.ends OR EXISTS(SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed'
    AND period_start<=c.ends AND (snapshot->>'periodEnd')::date>p_end) THEN RAISE EXCEPTION 'Invalid change or closed period'; END IF;
  INSERT INTO attendance_private.pay_contract_ends VALUES(c.id,p_end,btrim(p_reason),auth.uid(),clock_timestamp());
END $$;

CREATE OR REPLACE FUNCTION public.attendance_terminate_employment(p_employee_id uuid,p_last_day date,p_reason text)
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
    WHERE ps.site_id=s AND ps.employee_id=e.id AND r.state='closed' AND (r.snapshot->>'periodEnd')::date>p_last_day AND
      (line->'contract'->>'basis'='fixed' AND least((r.snapshot->>'periodEnd')::date,(line->'contract'->>'ends')::date)>p_last_day OR
       EXISTS (SELECT FROM jsonb_array_elements(line->'segments') part WHERE (part->'evidence'->>'day')::date>p_last_day))) THEN
    RAISE EXCEPTION 'Last employment day conflicts with closed payroll';
  END IF;
  UPDATE public.attendance_employees SET employment_active=false,enrollment_state='deactivated',pending_reason=NULL,last_employment_day=p_last_day
    WHERE id=e.id RETURNING * INTO e;
  PERFORM attendance_private.event(e,'Last employment day ' || to_char(p_last_day,'YYYY-MM-DD') || ': ' || btrim(p_reason));
  RETURN e.id;
END $$;

CREATE OR REPLACE FUNCTION public.payroll_remit(p_site uuid,p_run uuid,p_employee uuid,p_kind text,p_amount numeric,p_paid date,p_reference text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb;m attendance_private.pay_remittances;used numeric;r attendance_private.pay_runs;z text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT r FROM attendance_private.pay_runs WHERE id=p_run AND site_id=p_site AND state='closed';
  SELECT body INTO STRICT b FROM attendance_private.pay_slips WHERE site_id=p_site AND run_id=p_run AND employee_id=p_employee;
  IF p_kind IS NULL OR p_kind NOT IN ('wages','withholding','contribution') OR p_amount IS NULL OR p_amount<=0 OR p_amount>=1e14 OR scale(p_amount)>2 OR
      p_paid IS NULL OR p_paid<(r.snapshot->>'periodEnd')::date OR p_paid>(now() AT TIME ZONE (b->>'zone'))::date THEN RAISE EXCEPTION 'Invalid payment evidence'; END IF;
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

CREATE OR REPLACE FUNCTION public.payroll_post_journals(p_site uuid,p_run uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_accounting_control; a attendance_private.pay_accruals; r record;
  batch record; lines jsonb; entry uuid; settlements jsonb;
BEGIN
  -- Same site row lock as closure and evidence recording, also held by control changes.
  PERFORM attendance_private.pay_accounting_lock(p_site);
  SELECT (snapshot->>'periodEnd')::date AS earned_on,currency,(snapshot->>'gross')::numeric AS gross,
    (snapshot->>'net')::numeric AS net,(snapshot->>'withholding')::numeric AS withheld,
    (snapshot->>'contribution')::numeric AS contribution INTO STRICT r
    FROM attendance_private.pay_runs WHERE site_id=p_site AND id=p_run AND state='closed';
  SELECT * INTO c FROM attendance_private.pay_accounting_control WHERE site_id=p_site;
  SELECT * INTO a FROM attendance_private.pay_accruals WHERE run_id=p_run AND site_id=p_site;
  IF NOT FOUND THEN
    PERFORM attendance_private.validate_pay_accounts(p_site,c.mapping);
    IF r.gross IS NULL OR r.net IS NULL OR r.withheld IS NULL OR r.contribution IS NULL OR
      least(r.net,r.withheld,r.contribution)<0 OR r.net+r.withheld<>r.gross THEN RAISE EXCEPTION 'Invalid payroll totals'; END IF;
    SELECT jsonb_agg(jsonb_build_object('account_code',c.mapping->>role,'debit',dr,'credit',cr) ORDER BY role) INTO lines
      FROM (VALUES ('gross',r.gross,0),('employer',r.contribution,0),('wages',0,r.net),
        ('withholding',0,r.withheld),('contribution',0,r.contribution)) v(role,dr,cr) WHERE dr+cr>0;
    -- A genuinely zero run has no accounting entry (never invent a balancing amount).
    IF lines IS NOT NULL THEN entry:=attendance_private.pay_emit(p_site,p_run,r.currency,r.earned_on,c.locked_through,
      'accrual','Payroll accrual',lines); END IF;
    INSERT INTO attendance_private.pay_accruals VALUES(p_run,p_site,c.mapping,entry,auth.uid()) RETURNING * INTO a;
  END IF;

  -- One incremental settlement per payment date per posting, even when several
  -- workers or liabilities are paid. Later evidence never rewrites booked lines.
  FOR batch IN SELECT m.paid_on,array_agg(m.id ORDER BY m.id) ids,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='wages'),0) wages,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='withholding'),0) withheld,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='contribution'),0) contribution,sum(m.amount) total
    FROM attendance_private.pay_remittances m WHERE m.site_id=p_site AND m.run_id=p_run
      AND NOT EXISTS (SELECT FROM attendance_private.pay_settlement_links l WHERE l.remittance_id=m.id)
    GROUP BY m.paid_on ORDER BY m.paid_on LOOP
    PERFORM attendance_private.validate_pay_accounts(p_site,a.mapping);
    SELECT jsonb_agg(jsonb_build_object('account_code',a.mapping->>role,'debit',dr,'credit',cr) ORDER BY role) INTO lines
      FROM (VALUES ('wages',batch.wages,0),('withholding',batch.withheld,0),('contribution',batch.contribution,0),
        ('cash',0,batch.total)) v(role,dr,cr) WHERE dr+cr>0;
    entry:=attendance_private.pay_emit(p_site,p_run,r.currency,batch.paid_on,c.locked_through,
      'settlement:'||encode(sha256(convert_to(batch.ids::text,'UTF8')),'hex'),'Payroll settlement',lines);
    INSERT INTO attendance_private.pay_settlement_links SELECT id,entry,auth.uid() FROM unnest(batch.ids) AS id;
  END LOOP;
  SELECT coalesce(jsonb_agg(entry_id ORDER BY entry_id),'[]') INTO settlements FROM
    (SELECT DISTINCT l.entry_id FROM attendance_private.pay_settlement_links l JOIN attendance_private.pay_remittances m
      ON m.id=l.remittance_id WHERE m.site_id=p_site AND m.run_id=p_run) linked;
  RETURN jsonb_build_object('accrual',a.entry_id,'settlements',settlements);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_run_history(p_site uuid, p_state text, p_offset integer, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_state IS NULL OR p_state NOT IN ('all', 'draft', 'closed')
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000
    OR (p_from IS NULL) <> (p_to IS NULL)
    OR (p_from IS NOT NULL AND (NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_from > p_to)) THEN
    RAISE EXCEPTION 'Invalid payroll history filters or page';
  END IF;

  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC), '[]'::jsonb) FROM (
    SELECT period_start AS period, state, currency, snapshot->'periodEnd' AS "periodEnd",
      snapshot->'payDate' AS "payDate", jsonb_array_length(snapshot->'employees') AS "employeeCount",
      snapshot->'gross' AS gross, snapshot->'net' AS net,
      snapshot->'withholding' AS withholding, snapshot->'contribution' AS contribution
    FROM attendance_private.pay_runs
    WHERE site_id = p_site AND (p_state = 'all' OR state = p_state)
      -- Once the owner closes another range, an older-start draft can never
      -- be closed. Retain its stored row but do not advertise it for review.
      AND (state='closed' OR period_start >= coalesce((SELECT attendance_private.pay_next_start(p_site)), '-infinity'::date))
      AND (p_from IS NULL OR (snapshot->>'periodEnd')::date >= p_from)
      AND (p_to IS NULL OR period_start <= p_to)
    ORDER BY period_start DESC LIMIT 26 OFFSET p_offset
  ) q);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_my_slips(p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC,q.id),'[]') FROM (
    SELECT p.id,p.body->>'employer' employer,p.body->>'periodStart' period,p.body->>'periodEnd' AS "periodEnd"
    FROM attendance_private.pay_slips p JOIN public.attendance_employees e ON p.employee_id=e.id
    JOIN auth.users u ON u.id=e.user_id AND u.deleted_at IS NULL AND NOT u.is_anonymous
    WHERE u.id=auth.uid() AND (p.recipient IS NULL OR p.recipient=u.id)
    ORDER BY period DESC,p.id LIMIT 50 OFFSET least(greatest(p_offset,0),100000)) q
$$;

-- A weekly client may still act on a true calendar week, but cannot resize a
-- custom draft or use the retired review implementation to bypass continuity,
-- overlap, stale-revision, or overtime checks. Both paths take the same lock.
CREATE OR REPLACE FUNCTION public.payroll_review(p_site uuid,p_start date,p_close_revision text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF NOT EXISTS (SELECT FROM attendance_private.pay_calendars WHERE site_id=p_site
    AND isfinite(p_start) AND week_start=extract(isodow FROM p_start)) THEN
    RAISE EXCEPTION 'Select a pay week start';
  END IF;
  IF NOT EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND state='closed'
    AND period_start=p_start AND (snapshot->>'periodEnd')::date=p_start+6)
    AND EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=p_site
    AND (state='closed' OR period_start >= coalesce((SELECT attendance_private.pay_next_start(p_site)), '-infinity'::date))
    AND period_start<=p_start+6 AND (snapshot->>'periodEnd')::date>=p_start
    AND (period_start,(snapshot->>'periodEnd')::date) IS DISTINCT FROM (p_start,p_start+6)) THEN
    RAISE EXCEPTION 'Use explicit dates to review this payroll period';
  END IF;
  RETURN public.payroll_review_period(p_site,p_start,p_start+6,p_close_revision);
END $$;

CREATE OR REPLACE FUNCTION public.payroll_process_cutoffs() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg record; b jsonb; rev text; result text; processed integer:=0; failed integer:=0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Worker required'; END IF;
  FOR cfg IN SELECT x.site_id,x.next_period,x.authorized_by,cal.currency FROM attendance_private.pay_cutoffs x
    JOIN attendance_private.pay_calendars cal ON cal.site_id=x.site_id JOIN public.sites s ON s.id=x.site_id
    WHERE x.enabled AND s.archived_at IS NULL AND s.user_id=x.authorized_by AND x.next_period+7 <= (now() AT TIME ZONE cal.zone)::date
      AND (x.last_result IS DISTINCT FROM 'review_required' OR x.last_attempt < now()-interval '1 hour')
    ORDER BY x.last_attempt NULLS FIRST,x.site_id LIMIT 10 FOR UPDATE OF s SKIP LOCKED
  LOOP
    -- Same site lock as payroll_review and configure_cutoff; recheck latest intent after locking.
    IF NOT EXISTS (SELECT FROM attendance_private.pay_cutoffs x JOIN public.sites s ON s.id=x.site_id
      WHERE x.site_id=cfg.site_id AND x.enabled AND x.next_period=cfg.next_period AND s.archived_at IS NULL AND s.user_id=x.authorized_by
      AND x.authorized_by=cfg.authorized_by) THEN CONTINUE; END IF;
    BEGIN
      -- Never overwrite or step past a partially overlapping manual draft/run.
      IF EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=cfg.site_id
        AND (state='closed' OR period_start >= coalesce((SELECT attendance_private.pay_next_start(cfg.site_id)), '-infinity'::date))
        AND period_start<=cfg.next_period+6 AND (snapshot->>'periodEnd')::date>=cfg.next_period
        AND (period_start,(snapshot->>'periodEnd')::date) IS DISTINCT FROM (cfg.next_period,cfg.next_period+6)) THEN
        RAISE EXCEPTION 'Review cutoff against the saved payroll period';
      END IF;
      IF EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=cfg.site_id AND period_start=cfg.next_period) THEN result:='already_exists';
      ELSIF cfg.next_period <> attendance_private.pay_next_start(cfg.site_id) THEN
        RAISE EXCEPTION 'Cutoff is not the next payroll period';
      ELSE
        b:=attendance_private.pay_period_snapshot(cfg.site_id,cfg.next_period,cfg.next_period+6);rev:=encode(sha256(convert_to(b::text,'UTF8')),'hex');
        INSERT INTO attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot)
          VALUES(cfg.site_id,cfg.next_period,cfg.currency,'draft',rev,b);result:='draft';
      END IF;
      UPDATE attendance_private.pay_cutoffs SET last_attempt=clock_timestamp(),last_result=result,next_period=cfg.next_period+7 WHERE site_id=cfg.site_id;
      processed:=processed+1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE attendance_private.pay_cutoffs SET last_attempt=clock_timestamp(),last_result='review_required' WHERE site_id=cfg.site_id;
      failed:=failed+1;
    END;
  END LOOP;
  RETURN jsonb_build_object('processed',processed,'failed',failed);
END $$;

-- CREATE OR REPLACE preserves the existing RPC grants (worker: service_role
-- only; other RPCs: authenticated with site/owner checks). No new public RPCs.
NOTIFY pgrst,'reload schema';
COMMIT;
