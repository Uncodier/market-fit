BEGIN;

-- Personal clock navigation without a workspace seat, a site selector or directory access.
CREATE FUNCTION public.attendance_my_sites()
RETURNS TABLE(id uuid, site_id uuid, site_name text, display_name text, enrollment_state text, location_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id,e.site_id,s.name::text,e.display_name,e.enrollment_state,e.location_id
  FROM public.attendance_employees e JOIN public.sites s ON s.id=e.site_id
  WHERE e.user_id=(SELECT auth.uid()) AND s.archived_at IS NULL
  ORDER BY s.name,e.id;
$$;
REVOKE ALL ON FUNCTION public.attendance_my_sites() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_my_sites() TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;