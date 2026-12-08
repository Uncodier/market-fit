BEGIN;
SET LOCAL lock_timeout = '5s';

-- A deactivated clock enrollment alone does not end employment. Conversely,
-- a pending enrollment with active employment is a provisioned employee.
CREATE FUNCTION public.attendance_org_directory(
  p_site_id uuid, p_search text, p_department text, p_status text, p_offset integer, p_limit integer
) RETURNS TABLE(id uuid, display_name text, location_id uuid, job_title text, department text,
  employee_number text, manager_id uuid, needs_reassignment boolean, employment_active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF public.attendance_is_admin(p_site_id) IS NOT TRUE THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('active','terminated','all') OR p_search IS NULL OR length(p_search)>160
     OR (p_department IS NOT NULL AND length(btrim(p_department)) NOT BETWEEN 1 AND 160)
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 2000000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
  THEN RAISE EXCEPTION 'Invalid directory filter'; END IF;

  RETURN QUERY
    SELECT e.id,e.display_name,e.location_id,e.job_title,e.department,e.employee_number,
      m.id,r.manager_id IS NOT NULL AND m.id IS NULL,e.employment_active
    FROM public.attendance_employees e
    LEFT JOIN LATERAL (SELECT l.manager_id FROM attendance_private.reporting_lines l
      WHERE l.site_id=e.site_id AND l.employee_id=e.id AND l.effective_date<=current_date
      ORDER BY l.effective_date DESC LIMIT 1) r ON true
    LEFT JOIN public.attendance_employees m ON m.site_id=e.site_id AND m.id=r.manager_id AND m.employment_active
    WHERE e.site_id=p_site_id AND (e.employment_active OR e.enrollment_state='deactivated')
      AND (p_status='all' OR e.employment_active=(p_status='active'))
      AND (p_department IS NULL OR e.department=p_department)
      AND strpos(lower(concat_ws(' ',e.display_name,e.employee_number,e.department,e.job_title)),lower(p_search))>0
    ORDER BY lower(e.display_name),e.id LIMIT p_limit OFFSET p_offset;
END $$;

-- Return a scalar array so the Data API's result row cap cannot truncate options.
CREATE FUNCTION public.attendance_org_departments(p_site_id uuid) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF public.attendance_is_admin(p_site_id) IS NOT TRUE THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN ARRAY(SELECT d.department FROM (
    SELECT DISTINCT e.department FROM public.attendance_employees e
    WHERE e.site_id=p_site_id AND (e.employment_active OR e.enrollment_state='deactivated')
      AND nullif(btrim(e.department),'') IS NOT NULL
  ) d ORDER BY lower(d.department),d.department);
END $$;

REVOKE ALL ON FUNCTION public.attendance_org_directory(uuid,text,text,text,integer,integer),
  public.attendance_org_departments(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_org_directory(uuid,text,text,text,integer,integer),
  public.attendance_org_departments(uuid) TO authenticated;
COMMIT;