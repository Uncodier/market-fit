BEGIN;
-- Batch validation uses worked minutes and thresholds, never wages. It approves only
-- complete, unadjusted, unambiguous days when the WHOLE employee workweek is ordinary.
CREATE FUNCTION public.attendance_validate_ordinary_week(p_site uuid,p_start date,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE cal attendance_private.pay_calendars; emp record; item record; terms attendance_private.pay_terms;
  submitted integer:=0;exceptions integer:=0;checked integer:=0;week_minutes integer;daily_minutes integer;current_day date;
  seen boolean;ok boolean;last_id uuid;sheet jsonb;lo timestamptz;hi timestamptz;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  SELECT * INTO STRICT cal FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_start IS NULL OR NOT isfinite(p_start) OR extract(isodow FROM p_start)<>cal.week_start OR p_start+7>(now() AT TIME ZONE cal.zone)::date THEN RAISE EXCEPTION 'Completed contract week required'; END IF;
  IF EXISTS(SELECT FROM attendance_private.pay_runs WHERE site_id=p_site AND period_start=p_start AND state='closed') THEN RAISE EXCEPTION 'Payroll closed'; END IF;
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
      PERFORM public.attendance_timesheet_approve(p_site,emp.id,item.location_id,item.work_date,sheet->>'revision');submitted:=submitted+1;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('approvedDays',submitted,'reviewEmployees',exceptions,'checkedEmployees',checked,'next',CASE WHEN checked=25 THEN last_id END);
END $$;
REVOKE ALL ON FUNCTION public.attendance_validate_ordinary_week(uuid,date,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_validate_ordinary_week(uuid,date,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;