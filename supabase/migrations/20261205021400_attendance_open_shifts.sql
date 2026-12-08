BEGIN;
CREATE FUNCTION public.attendance_open_shifts(p_site uuid,p_location uuid DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS TABLE(employee_id uuid,display_name text,location_id uuid,branch_name text,opened_at timestamptz,time_zone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.attendance_is_admin(p_site) OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
    RAISE EXCEPTION 'Open shifts unavailable';
  END IF;
  RETURN QUERY WITH events AS (
    SELECT p.employee_id,p.location_id,p.action,p.id,coalesce(c.proposed_at,p.recorded_at) AS at_time,p.time_zone
    FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.site_id=p.site_id AND c.punch_id=p.id AND c.status='approved'
    WHERE p.site_id=p_site
    UNION ALL
    SELECT c.employee_id,c.location_id,c.action,c.id,c.proposed_at,NULL::text FROM public.attendance_corrections c
    WHERE c.site_id=p_site AND c.punch_id IS NULL AND c.status='approved'
  ), latest AS (
    SELECT DISTINCT ON (v.employee_id) v.* FROM events v ORDER BY v.employee_id,v.at_time DESC,v.id DESC
  ) SELECT e.id,e.display_name,v.location_id,l.name::text,v.at_time,coalesce(v.time_zone,'UTC')
    FROM latest v JOIN public.attendance_employees e ON e.id=v.employee_id AND e.site_id=p_site
    JOIN public.locations l ON l.id=v.location_id AND l.site_id=p_site
    WHERE v.action='in' AND (p_location IS NULL OR v.location_id=p_location)
    ORDER BY v.at_time,e.id LIMIT 50 OFFSET p_offset;
END $$;
REVOKE ALL ON FUNCTION public.attendance_open_shifts(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_open_shifts(uuid,uuid,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;