BEGIN;
CREATE TABLE attendance_private.pay_cutoffs (
  site_id uuid PRIMARY KEY REFERENCES attendance_private.pay_calendars(site_id),
  authorized_by uuid NOT NULL, next_period date NOT NULL, enabled boolean NOT NULL,
  last_attempt timestamptz, last_result text CHECK(last_result IN ('draft','already_exists','review_required'))
);
ALTER TABLE attendance_private.pay_cutoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.pay_cutoffs FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.payroll_configure_cutoff(p_site uuid,p_first date,p_enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cal attendance_private.pay_calendars;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'Choose a cutoff policy'; END IF;
  IF NOT p_enabled THEN UPDATE attendance_private.pay_cutoffs SET enabled=false WHERE site_id=p_site; RETURN; END IF;
  IF p_first IS NULL OR NOT isfinite(p_first) OR extract(isodow FROM p_first)<>cal.week_start THEN RAISE EXCEPTION 'Select a pay week start'; END IF;
  INSERT INTO attendance_private.pay_cutoffs(site_id,authorized_by,next_period,enabled) VALUES(p_site,auth.uid(),p_first,true)
    ON CONFLICT(site_id) DO UPDATE SET authorized_by=excluded.authorized_by,next_period=excluded.next_period,enabled=true,last_result=NULL;
END $$;

-- Worker can prepare drafts for configured sites only. It cannot close runs,
-- release statements, apply remittances, post a journal or read individual pay.
CREATE FUNCTION public.payroll_process_cutoffs() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
      IF EXISTS (SELECT FROM attendance_private.pay_runs WHERE site_id=cfg.site_id AND period_start=cfg.next_period) THEN result:='already_exists';
      ELSE
        b:=attendance_private.pay_snapshot(cfg.site_id,cfg.next_period);rev:=encode(sha256(convert_to(b::text,'UTF8')),'hex');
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
REVOKE ALL ON FUNCTION public.payroll_configure_cutoff(uuid,date,boolean),public.payroll_process_cutoffs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_configure_cutoff(uuid,date,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.payroll_process_cutoffs() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;