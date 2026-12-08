BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX attendance_correction_branch_queue ON public.attendance_corrections
  (site_id, location_id, status, requested_at DESC, id DESC);
CREATE INDEX attendance_correction_status_queue ON public.attendance_corrections
  (site_id, status, requested_at DESC, id DESC);

-- Dedicated admin projection; personal receipts do not include directory data.
CREATE FUNCTION public.attendance_correction_queue(p_site uuid, p_location uuid, p_status text,
  p_before_at timestamptz, p_before_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.attendance_is_admin(p_site) THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF (p_status IS NOT NULL AND p_status NOT IN ('pending','approved','rejected','pending_adjustment'))
    OR ((p_before_at IS NULL) <> (p_before_id IS NULL)) OR NOT isfinite(p_before_at) THEN
    RAISE EXCEPTION 'Invalid queue filter';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(q.item ORDER BY q.requested_at DESC,q.id DESC),'[]') FROM (
    SELECT c.requested_at,c.id,public.attendance_correction_receipt(c) || jsonb_build_object(
      'displayName',e.display_name,'employeeNumber',e.employee_number,'branchName',l.name,
      'timeZone',coalesce(scan.time_zone,p.time_zone,(SELECT s.time_zone FROM public.attendance_sign_policies s
        WHERE (s.site_id,s.location_id)=(c.site_id,c.location_id) AND s.configured_at<=c.proposed_at
        ORDER BY s.version DESC LIMIT 1),'UTC'),
      'canReview',c.status='pending' AND c.requested_by<>auth.uid() AND e.user_id IS DISTINCT FROM auth.uid()) AS item
    FROM public.attendance_corrections c
    JOIN public.attendance_employees e ON (e.site_id,e.id)=(c.site_id,c.employee_id)
    JOIN public.locations l ON (l.site_id,l.id)=(c.site_id,c.location_id)
    LEFT JOIN public.attendance_punches p ON (p.site_id,p.employee_id,p.id)=(c.site_id,c.employee_id,c.punch_id)
    LEFT JOIN public.attendance_sign_policies scan ON (scan.site_id,scan.location_id,scan.version)=(p.site_id,p.scan_location_id,p.scan_version)
    WHERE c.site_id=p_site AND (p_location IS NULL OR c.location_id=p_location)
      AND (p_status IS NULL OR c.status=p_status)
      AND (p_before_at IS NULL OR (c.requested_at,c.id)<(p_before_at,p_before_id))
    ORDER BY c.requested_at DESC,c.id DESC LIMIT 26 -- 25 visible plus lookahead
  ) q);
END $$;
REVOKE ALL ON FUNCTION public.attendance_correction_queue(uuid,uuid,text,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_correction_queue(uuid,uuid,text,timestamptz,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
