BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.attendance_employee_profile(p_site uuid, p_employee uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN (SELECT jsonb_build_object('id',e.id,'display_name',e.display_name,'employment_active',e.employment_active,
    'location_id',e.location_id,'job_title',e.job_title,'department',e.department,'employee_number',e.employee_number,
    'manager_id',m.id,'manager_name',m.display_name,'branch_name',l.name,'needs_reassignment',r.manager_id IS NOT NULL AND m.id IS NULL)
    FROM public.attendance_employees e
    LEFT JOIN LATERAL (SELECT line.manager_id FROM attendance_private.reporting_lines line
      WHERE line.site_id=e.site_id AND line.employee_id=e.id AND line.effective_date<=current_date
      ORDER BY line.effective_date DESC LIMIT 1) r ON true
    LEFT JOIN public.attendance_employees m ON m.site_id=e.site_id AND m.id=r.manager_id AND m.employment_active
    LEFT JOIN public.locations l ON l.site_id=e.site_id AND l.id=e.location_id
    WHERE e.site_id=p_site AND e.id=p_employee AND (e.employment_active OR e.enrollment_state='deactivated'));
END $$;

CREATE FUNCTION public.attendance_employee_punches(p_site uuid, p_employee uuid, p_from date, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR NOT EXISTS (
    SELECT FROM public.attendance_employees e WHERE e.site_id=p_site AND e.id=p_employee
    AND (e.employment_active OR e.enrollment_state='deactivated')
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_from IS NULL OR p_from NOT BETWEEN date '0001-01-01' AND date '9999-12-01'
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'action',q.action,
    'recordedAt',to_char(q.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'timeZone',q.time_zone,'branch',l.name) ORDER BY q.recorded_at DESC,q.id DESC),'[]')
    FROM (SELECT p.id,p.action,p.recorded_at,p.time_zone,p.location_id FROM public.attendance_punches p
      WHERE p.site_id=p_site AND p.employee_id=p_employee
      AND p.recorded_at >= (p_from::timestamp AT TIME ZONE 'UTC')
      AND p.recorded_at < ((p_from+30)::timestamp AT TIME ZONE 'UTC')
      ORDER BY p.recorded_at DESC,p.id DESC LIMIT 21 OFFSET p_offset) q
    LEFT JOIN public.locations l ON l.site_id=p_site AND l.id=q.location_id);
END $$;

CREATE FUNCTION public.payroll_employee_setup(p_site uuid, p_employee uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- Match the existing payroll owner boundary without locking the site for a read.
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR public.current_user_site_role(p_site) IS DISTINCT FROM 'owner'
    THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  RETURN jsonb_build_object('calendar',(SELECT to_jsonb(c)-'actor' FROM attendance_private.pay_calendars c WHERE c.site_id=p_site),
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT e.id,e.display_name name,
      (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.starts DESC),'[]') FROM (
        SELECT id,starts,ends,contract_type,basis,rate FROM attendance_private.pay_terms
        WHERE site_id=p_site AND employee_id=e.id ORDER BY starts DESC LIMIT 8
      ) v) assignments FROM public.attendance_employees e WHERE e.site_id=p_site AND e.id=p_employee
        AND (e.employment_active OR e.enrollment_state='deactivated')) q));
END $$;

REVOKE ALL ON FUNCTION public.attendance_employee_profile(uuid,uuid), public.attendance_employee_punches(uuid,uuid,date,integer),
  public.payroll_employee_setup(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_employee_profile(uuid,uuid), public.attendance_employee_punches(uuid,uuid,date,integer),
  public.payroll_employee_setup(uuid,uuid) TO authenticated;
COMMIT;