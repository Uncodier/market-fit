BEGIN;
SET LOCAL lock_timeout = '5s';

-- Assets can host the assistant without access to the Canvas editor. Reuse the
-- same actor-verified rollout read as the assistant API, not the editor grant.
CREATE OR REPLACE FUNCTION public.read_workspace_screen_scope(p_site_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE scope jsonb := public.workspace_screen_scope_before_canvas(p_site_id);
BEGIN
  IF scope IS NULL THEN RETURN NULL; END IF;
  RETURN scope || jsonb_build_object(
    'canvas_features', public.read_canvas_features(p_site_id),
    'screen_assistant', coalesce(public.read_screen_assistant_features(p_site_id)->'assistant' = 'true'::jsonb, false)
  );
END; $$;
REVOKE ALL ON FUNCTION public.read_workspace_screen_scope(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_workspace_screen_scope(uuid) TO authenticated;
COMMIT;