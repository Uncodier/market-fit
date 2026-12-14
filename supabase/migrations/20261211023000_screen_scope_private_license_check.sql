BEGIN;
SET LOCAL lock_timeout='5s';
-- The runtime inherits authenticated RLS, not direct EXECUTE on the internal
-- licensing function. Keep the same membership/license predicate inside the
-- existing private flag helper; never accept an actor or member ID as input.
CREATE OR REPLACE FUNCTION screen_turn_private.assistant_rollout(s uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT FROM public.canvas_site_features f WHERE f.site_id=$1 AND f.assistant_enabled)
    AND EXISTS(SELECT FROM public.sites s WHERE s.id=$1 AND s.archived_at IS NULL AND (s.user_id=auth.uid() OR EXISTS(
      SELECT FROM public.site_members m WHERE m.site_id=s.id AND m.user_id=auth.uid() AND m.status='active' AND NOT m.license_suspended
        AND public.site_member_has_effective_license(m.id) IS TRUE)));
$$;

CREATE OR REPLACE FUNCTION public.read_screen_assistant_features(p_site_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET row_security=on SET search_path='' AS $$
DECLARE sc jsonb:=public.workspace_screen_scope_before_canvas(p_site_id);
BEGIN
  RETURN jsonb_build_object('assistant',coalesce(auth.uid() IS NOT NULL AND auth.jwt()->>'role'='authenticated'
    AND coalesce(auth.jwt()->>'is_anonymous','false')='false' AND sc->>'actor_id'=auth.uid()::text AND sc->>'site_id'=p_site_id::text
    AND sc->'location_restricted'='false'::jsonb AND public.user_can(p_site_id,'select') IS TRUE
    AND public.current_user_has_site_location_restrictions(p_site_id) IS FALSE
    AND (sc->>'role' IN ('owner','admin') OR NOT ((sc->'blocked_screens') ?| ARRAY['aiWorkspace','robots']))
    AND screen_turn_private.assistant_rollout(p_site_id),false));
END; $$;

NOTIFY pgrst,'reload schema';
COMMIT;
