BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the dated overload available to older app versions during rollout.
CREATE FUNCTION public.attendance_employee_punches(p_site uuid, p_employee uuid, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR NOT EXISTS (
    SELECT FROM public.attendance_employees e WHERE e.site_id=p_site AND e.id=p_employee
      AND (e.employment_active OR e.enrollment_state='deactivated')
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 2000000 THEN RAISE EXCEPTION 'Invalid page'; END IF;

  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'action',q.action,
    'recordedAt',to_char(q.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'timeZone',q.time_zone,'branch',l.name) ORDER BY q.recorded_at DESC,q.id DESC),'[]')
    FROM (SELECT p.id,p.action,p.recorded_at,p.time_zone,p.location_id FROM public.attendance_punches p
      WHERE p.site_id=p_site AND p.employee_id=p_employee
      ORDER BY p.recorded_at DESC,p.id DESC LIMIT 21 OFFSET p_offset) q
    LEFT JOIN public.locations l ON l.site_id=p_site AND l.id=q.location_id);
END $$;

REVOKE ALL ON FUNCTION public.attendance_employee_punches(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_employee_punches(uuid,uuid,integer) TO authenticated;
COMMIT;