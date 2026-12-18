-- Keep the privileged graph payload behind the existing server-side validator.
-- A share can make SELECT succeed without authorizing any diagram mutation.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $$ DECLARE writer regprocedure := 'public.save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb)'::regprocedure;
BEGIN
  IF has_function_privilege('authenticated', writer, 'execute') OR has_function_privilege('anon', writer, 'execute')
    OR NOT has_function_privilege('service_role', writer, 'execute') THEN
    RAISE EXCEPTION 'Record diagrams require a service-only writer';
  END IF;
END $$;

CREATE ROLE record_diagram_actor NOLOGIN INHERIT NOBYPASSRLS;
GRANT authenticated TO record_diagram_actor;
GRANT record_diagram_actor TO CURRENT_USER;
CREATE SCHEMA record_diagram_private;
REVOKE ALL ON SCHEMA record_diagram_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, CREATE ON SCHEMA record_diagram_private TO record_diagram_actor;

-- Only service_role may supply an actor, taken from auth.getUser() on the
-- server. This non-owner role inherits authenticated SELECT and UPDATE RLS.
CREATE FUNCTION record_diagram_private.lock_for_actor(actor uuid, document_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE site uuid;
BEGIN
  IF actor IS NULL OR NOT pg_catalog.row_security_active('public.records'::regclass) THEN
    RAISE insufficient_privilege USING MESSAGE='Record not found or access denied';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',actor,'is_anonymous',false)::text,true),
    set_config('request.jwt.claim.sub',actor::text,true), set_config('request.jwt.claim.role','authenticated',true);
  SELECT r.site_id INTO site FROM public.records r WHERE r.id=document_id AND public.record_can_edit(r)
    AND public.current_user_has_location_restrictions() IS FALSE FOR NO KEY UPDATE OF r NOWAIT;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Record not found or access denied'; END IF;
  -- Don't wait on a lifecycle operation which may itself be waiting on the row.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('records-trash:' || site::text, 0)) THEN
    RAISE lock_not_available USING MESSAGE='Another Records change is in progress';
  END IF;
END $$;
ALTER FUNCTION record_diagram_private.lock_for_actor(uuid,uuid) OWNER TO record_diagram_actor;
REVOKE CREATE ON SCHEMA record_diagram_private FROM record_diagram_actor;
REVOKE ALL ON FUNCTION record_diagram_private.lock_for_actor(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA record_diagram_private TO service_role;
GRANT EXECUTE ON FUNCTION record_diagram_private.lock_for_actor(uuid,uuid) TO service_role;

CREATE FUNCTION public.save_my_record_diagram(p_actor_id uuid,p_record_id uuid,p_expected_revision bigint,
  p_viewport jsonb,p_nodes jsonb,p_edges jsonb) RETURNS TABLE(revision bigint,changed_node_ids uuid[])
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
DECLARE claims text := current_setting('request.jwt.claims',true); sub text := current_setting('request.jwt.claim.sub',true);
  original_role text := current_setting('request.jwt.claim.role',true);
BEGIN
  PERFORM record_diagram_private.lock_for_actor(p_actor_id,p_record_id);
  -- Restore service claims while retaining the row and lifecycle locks. Errors
  -- roll the whole statement back, including the temporary claim settings.
  PERFORM set_config('request.jwt.claims',coalesce(claims,''),true),set_config('request.jwt.claim.sub',coalesce(sub,''),true),
    set_config('request.jwt.claim.role',coalesce(original_role,''),true);
  RETURN QUERY SELECT * FROM public.save_record_diagram(p_record_id,p_expected_revision,p_viewport,p_nodes,p_edges);
END $$;
REVOKE ALL ON FUNCTION public.save_my_record_diagram(uuid,uuid,bigint,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_my_record_diagram(uuid,uuid,bigint,jsonb,jsonb,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;