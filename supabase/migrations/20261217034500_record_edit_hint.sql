-- A PostgREST computed field on an already RLS-visible row, not a write grant.
-- Return it in the list/detail select so clients need no per-document request.
BEGIN;
CREATE FUNCTION public.record_can_edit(public.records) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT $1.deleted_at IS NULL AND (SELECT auth.uid()) IS NOT NULL
    AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
    AND public.user_can($1.site_id, 'update') IS TRUE
    AND public.record_row_access($1.site_id, $1.created_by_user_id, $1.relations) IS TRUE;
$$;
REVOKE ALL ON FUNCTION public.record_can_edit(public.records) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_can_edit(public.records) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;