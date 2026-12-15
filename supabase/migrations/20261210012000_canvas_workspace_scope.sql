BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the existing workspace startup read singular; the original invoker
-- function continues to own membership, license, archive and location checks.
ALTER FUNCTION public.read_workspace_screen_scope(uuid) RENAME TO workspace_screen_scope_before_canvas;
CREATE FUNCTION public.read_workspace_screen_scope(p_site_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  scope jsonb := public.workspace_screen_scope_before_canvas(p_site_id);
BEGIN
  IF scope IS NULL THEN RETURN NULL; END IF;
  RETURN scope || jsonb_build_object('canvas_features', public.read_canvas_features(p_site_id));
END; $$;
REVOKE ALL ON FUNCTION public.read_workspace_screen_scope(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_workspace_screen_scope(uuid) TO authenticated;
COMMIT;