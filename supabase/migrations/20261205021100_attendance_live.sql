-- Display preview only. No phone/device enrollment, punch or fallback RPC.
-- At most one current display per branch; replacement invalidates the old
-- display handle as well as its QR. Neither value is an identity credential.
BEGIN;
CREATE TABLE attendance_private.live_displays (
  site_id uuid NOT NULL,
  location_id uuid PRIMARY KEY,
  display_id uuid NOT NULL UNIQUE,
  token uuid NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (site_id, location_id) REFERENCES public.locations(site_id, id) ON DELETE CASCADE
);
ALTER TABLE attendance_private.live_displays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.live_displays FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.attendance_preview_live_display(p_site uuid, p_location uuid, p_display uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d attendance_private.live_displays;
BEGIN
  IF auth.uid() IS NULL OR public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Not authorized'; END IF;
  PERFORM 1 FROM public.sites WHERE id=p_site AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable'; END IF;
  PERFORM 1 FROM public.locations WHERE site_id=p_site AND id=p_location AND is_active FOR SHARE;
  IF NOT FOUND OR public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  IF p_display IS NULL THEN
    INSERT INTO attendance_private.live_displays VALUES
      (p_site,p_location,gen_random_uuid(),gen_random_uuid(),clock_timestamp()+interval '30 seconds')
      ON CONFLICT(location_id) DO UPDATE SET display_id=excluded.display_id, token=excluded.token, expires_at=excluded.expires_at
      RETURNING * INTO d;
  ELSE
    UPDATE attendance_private.live_displays SET token=gen_random_uuid(),expires_at=clock_timestamp()+interval '30 seconds'
      WHERE site_id=p_site AND location_id=p_location AND display_id=p_display RETURNING * INTO d;
    IF NOT FOUND THEN RAISE EXCEPTION 'Display unavailable'; END IF;
  END IF;
  RETURN jsonb_build_object('token',d.token,'displayId',d.display_id,'expiresAt',d.expires_at);
END $$;

CREATE FUNCTION public.attendance_revoke_live_display(p_site uuid,p_location uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  DELETE FROM attendance_private.live_displays WHERE site_id=p_site AND location_id=p_location;
  RETURN true;
END $$;

CREATE FUNCTION public.attendance_resolve_live_preview(p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE branch_name text;
BEGIN
  SELECT l.name INTO branch_name FROM attendance_private.live_displays d
    JOIN public.sites s ON s.id=d.site_id AND s.archived_at IS NULL
    JOIN public.locations l ON (l.site_id,l.id)=(d.site_id,d.location_id) AND l.is_active
    JOIN public.attendance_employees e ON e.site_id=d.site_id AND e.user_id=auth.uid()
      AND e.employment_active AND e.enrollment_state='active'
    JOIN auth.users u ON u.id=e.user_id AND u.deleted_at IS NULL AND u.is_anonymous IS FALSE
    JOIN public.attendance_employee_locations a ON (a.site_id,a.employee_id,a.location_id)=(d.site_id,e.id,d.location_id)
    WHERE d.token=p_token AND d.expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Preview unavailable'; END IF;
  RETURN jsonb_build_object('branchName',branch_name,'status','not_recorded');
END $$;

REVOKE ALL ON FUNCTION public.attendance_preview_live_display(uuid,uuid,uuid), public.attendance_revoke_live_display(uuid,uuid),
  public.attendance_resolve_live_preview(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attendance_preview_live_display(uuid,uuid,uuid), public.attendance_revoke_live_display(uuid,uuid),
  public.attendance_resolve_live_preview(uuid) TO authenticated;
COMMIT;