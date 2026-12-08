BEGIN;
SET LOCAL lock_timeout='5s';

-- A request never rewrites evidence or bypasses the independent review.
CREATE FUNCTION public.attendance_request_admin_correction(p_site uuid,p_punch uuid,
  p_proposed timestamptz,p_reason text,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.attendance_punches; c public.attendance_corrections;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  IF p_proposed IS NULL OR NOT isfinite(p_proposed) OR p_proposed>statement_timestamp()
    OR p_proposed<'0001-01-01 UTC'::timestamptz OR p_reason IS NULL
    OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 OR p_request IS NULL THEN
    RAISE EXCEPTION 'Invalid attendance correction';
  END IF;
  SELECT * INTO STRICT p FROM public.attendance_punches WHERE site_id=p_site AND id=p_punch;
  PERFORM 1 FROM public.attendance_employees WHERE site_id=p_site AND id=p.employee_id
    AND user_id IS DISTINCT FROM auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee unavailable for correction'; END IF;
  IF p_proposed=p.recorded_at THEN RAISE EXCEPTION 'Propose a different time'; END IF;
  SELECT * INTO c FROM public.attendance_corrections WHERE employee_id=p.employee_id AND request_id=p_request;
  IF FOUND THEN
    IF (c.requested_by,c.punch_id,c.proposed_at,c.reason) IS DISTINCT FROM (auth.uid(),p.id,p_proposed,btrim(p_reason)) THEN
      RAISE EXCEPTION 'Request conflicts';
    END IF;
  ELSE
    INSERT INTO public.attendance_corrections(site_id,employee_id,location_id,punch_id,action,original_at,proposed_at,reason,request_id,requested_by)
    VALUES(p.site_id,p.employee_id,p.location_id,p.id,p.action,p.recorded_at,p_proposed,btrim(p_reason),p_request,auth.uid()) RETURNING * INTO c;
  END IF;
  RETURN public.attendance_correction_receipt(c);
END $$;
REVOKE ALL ON FUNCTION public.attendance_request_admin_correction(uuid,uuid,timestamptz,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_request_admin_correction(uuid,uuid,timestamptz,text,uuid) TO authenticated;

-- Expose a source punch only when the open shift has an uncorrected original.
DROP FUNCTION public.attendance_open_shifts(uuid,uuid,integer);
CREATE FUNCTION public.attendance_open_shifts(p_site uuid,p_location uuid DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS TABLE(employee_id uuid,display_name text,location_id uuid,branch_name text,opened_at timestamptz,time_zone text,punch_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN
    RAISE EXCEPTION 'Open shifts unavailable';
  END IF;
  RETURN QUERY WITH events AS (
    SELECT p.employee_id,p.location_id,p.action,p.id,coalesce(c.proposed_at,p.recorded_at) AS at_time,p.time_zone,
      CASE WHEN c.id IS NULL THEN p.id END AS source_punch
    FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.site_id=p.site_id AND c.punch_id=p.id AND c.status='approved'
    WHERE p.site_id=p_site
    UNION ALL
    SELECT c.employee_id,c.location_id,c.action,c.id,c.proposed_at,NULL::text,NULL::uuid FROM public.attendance_corrections c
    WHERE c.site_id=p_site AND c.punch_id IS NULL AND c.status='approved'
  ), latest AS (
    SELECT DISTINCT ON (v.employee_id) v.* FROM events v ORDER BY v.employee_id,v.at_time DESC,v.id DESC
  ) SELECT e.id,e.display_name,v.location_id,l.name::text,v.at_time,coalesce(v.time_zone,'UTC'),v.source_punch
    FROM latest v JOIN public.attendance_employees e ON e.id=v.employee_id AND e.site_id=p_site
    JOIN public.locations l ON l.id=v.location_id AND l.site_id=p_site
    WHERE v.action='in' AND (p_location IS NULL OR v.location_id=p_location)
    ORDER BY v.at_time,e.id LIMIT 50 OFFSET p_offset;
END $$;
REVOKE ALL ON FUNCTION public.attendance_open_shifts(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_open_shifts(uuid,uuid,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;