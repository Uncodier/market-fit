BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Pending bindings belong to a workspace, not to its optional feature settings.
ALTER TABLE canvas_private.binding_prepares
  DROP CONSTRAINT binding_prepares_site_id_fkey,
  ADD CONSTRAINT binding_prepares_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION canvas_private.site_can(p_site_id uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT p_action IN ('select','insert','update','delete') AND canvas_private.site_visible(p_site_id)
    AND public.user_can(p_site_id,p_action) IS TRUE;
$$;

CREATE OR REPLACE FUNCTION public.read_canvas_features(p_site_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT CASE WHEN canvas_private.site_visible(p_site_id) THEN
    jsonb_build_object('editor',true,'assistant',coalesce(f.assistant_enabled,false),'media',coalesce(f.media_enabled,false))
    ELSE '{"editor":false,"assistant":false,"media":false}'::jsonb END
  FROM (VALUES (p_site_id)) AS requested(site_id) LEFT JOIN public.canvas_site_features f USING(site_id);
$$;

CREATE OR REPLACE FUNCTION canvas_private.execute_command(p_site_id uuid,p_operation_id uuid,p_command jsonb,p_request_id uuid,p_step integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE action text; cap text; target uuid; problem text; digest bytea; previous public.canvas_operations%ROWTYPE;
  pending canvas_private.binding_prepares; outcome jsonb; actor uuid:=auth.uid(); used integer;
  effect_request uuid; effect_step integer;
BEGIN
  IF actor IS NULL OR canvas_private.site_can(p_site_id,'select') IS NOT TRUE THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_operation_id IS NULL THEN RETURN canvas_private.failure('invalid_input'); END IF;
  problem:=canvas_private.validate_command(p_command);
  IF problem IS NOT NULL THEN RETURN canvas_private.failure(problem); END IF;
  action:=p_command->>'action'; cap:=canvas_private.command_cap(action); target:=(p_command->>'canvas_id')::uuid;
  IF canvas_private.site_can(p_site_id,cap) IS NOT TRUE THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF target IS NOT NULL AND canvas_private.can_row(p_site_id,target,'select') IS NOT TRUE THEN RETURN canvas_private.failure('not_found'); END IF;
  IF (p_request_id IS NULL)<>(p_step IS NULL) OR p_step NOT BETWEEN 1 AND 10 THEN RAISE invalid_parameter_value; END IF;
  -- The same input hash fences preparation, the attester's verdict, terminal
  -- outcomes (including no-ops/errors), and both replay paths. The role which
  -- validated the turn supplies its immutable request and checked step; the
  -- editor wrapper can only supply NULLs. JSON arrays cannot collide with a
  -- legacy bare command object or with the other channel's envelope.
  digest:=sha256(convert_to((CASE WHEN p_request_id IS NULL THEN jsonb_build_array('editor',p_command)
    ELSE jsonb_build_array('agent',p_request_id,p_step,p_command) END)::text,'UTF8'));
  -- Coordinate with optional feature changes when a settings row exists.
  -- A workspace with no settings still takes the same per-site command fence.
  PERFORM FROM public.canvas_site_features WHERE site_id=p_site_id FOR SHARE;
  PERFORM pg_advisory_xact_lock(hashtextextended('canvas-command:'||p_site_id::text,24000));
  IF canvas_private.site_can(p_site_id,cap) IS NOT TRUE THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF target IS NOT NULL AND canvas_private.can_row(p_site_id,target,'select') IS NOT TRUE THEN RETURN canvas_private.failure('not_found'); END IF;
  SELECT * INTO previous FROM public.canvas_operations o WHERE (o.site_id,o.actor_id,o.operation_id)=(p_site_id,actor,p_operation_id);
  IF FOUND THEN
    IF canvas_private.site_can(p_site_id,canvas_private.command_cap(previous.command)) IS NOT TRUE
      OR (previous.target_id IS NOT NULL AND canvas_private.can_row(p_site_id,previous.target_id,'select') IS NOT TRUE)
      OR (previous.result_id IS NOT NULL AND canvas_private.can_row(p_site_id,previous.result_id,'select') IS NOT TRUE) THEN
      RETURN canvas_private.failure('not_found'); END IF;
    IF previous.input_hash=digest THEN RETURN previous.outcome; END IF;

    -- Pre-C13 hashes covered only the command. Successful screen writes (even
    -- no-ops) linked this key to exactly one request/step in the same transaction.
    -- Use that link, not a revision's producer. No link means only the editor
    -- may read the old outcome; failed legacy writes have no provable origin.
    SELECT e.request_id,e.step INTO effect_request,effect_step FROM screen_turn_private.effects e
      WHERE (e.site_id,e.actor,e.operation_id)=(previous.site_id,previous.actor_id,previous.operation_id);
    IF (effect_request,effect_step) IS NOT DISTINCT FROM (p_request_id,p_step)
      AND (previous.outcome->'saved'='true'::jsonb OR (p_request_id IS NULL AND jsonb_typeof(previous.outcome#>'{error,code}')='string'))
      AND previous.input_hash=sha256(convert_to(p_command::text,'UTF8')) THEN
      RETURN previous.outcome;
    END IF;
    RETURN canvas_private.failure('operation_mismatch');
  END IF;
  -- One bounded, private pending ledger per site. Matching retries do not
  -- extend the TTL, consume additional slots, or persist source in a receipt.
  DELETE FROM canvas_private.binding_prepares WHERE site_id=p_site_id AND expires_at<=clock_timestamp();
  SELECT * INTO pending FROM canvas_private.binding_prepares b WHERE (b.site_id,b.actor_id,b.operation_id)=(p_site_id,actor,p_operation_id);
  IF FOUND AND pending.input_hash<>digest THEN
    IF canvas_private.site_can(p_site_id,canvas_private.command_cap(pending.command)) IS NOT TRUE
      OR (pending.target_id IS NOT NULL AND canvas_private.can_row(p_site_id,pending.target_id,'select') IS NOT TRUE) THEN
      RETURN canvas_private.failure('not_found'); END IF;
    RETURN canvas_private.failure('operation_mismatch');
  END IF;
  SELECT operation_count INTO used FROM canvas_private.site_usage WHERE site_id=p_site_id FOR UPDATE;
  IF used>=200000 THEN RETURN canvas_private.failure('quota_exceeded'); END IF;
  outcome:=canvas_private.apply_command(p_site_id,p_operation_id,digest,p_command,CASE WHEN p_request_id IS NULL THEN 'editor' ELSE 'agent' END);
  IF outcome ? 'binding_required' THEN RETURN outcome; END IF;
  INSERT INTO canvas_private.site_usage AS u(site_id,operation_count) VALUES (p_site_id,1)
    ON CONFLICT (site_id) DO UPDATE SET operation_count=u.operation_count+1;
  INSERT INTO public.canvas_operations(site_id,actor_id,operation_id,input_hash,command,target_id,result_id,result_version,outcome)
    VALUES (p_site_id,actor,p_operation_id,digest,action,target,(outcome->>'canvas_id')::uuid,(outcome->>'version')::integer,outcome);
  DELETE FROM canvas_private.binding_prepares WHERE (site_id,actor_id,operation_id)=(p_site_id,actor,p_operation_id);
  RETURN outcome;
END; $$;

CREATE OR REPLACE FUNCTION screen_turn_private.lock_rollout(s uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (public.read_canvas_features(s)->'assistant') IS DISTINCT FROM 'true'::jsonb THEN RAISE insufficient_privilege; END IF;
  PERFORM FROM public.canvas_site_features WHERE site_id=s AND assistant_enabled FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END; $$;

CREATE OR REPLACE FUNCTION canvas_private.read_layer(p_site uuid,p_canvas uuid,p_version int,p_layer text) RETURNS SETOF canvas_private.media_layers
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT l.* FROM canvas_private.media_layers l JOIN canvas_private.canvas_revision_assets r USING(canvas_id,version,asset_id)
    JOIN canvas_private.checked_source(p_site,l.asset_id) s ON (s.digest,s.object_id,s.object_version)=(r.digest,r.object_id,r.object_version)
    WHERE (r.site_id,l.canvas_id,l.version,l.layer_id)=(p_site,p_canvas,p_version,p_layer) AND canvas_private.can_row(p_site,p_canvas,'select')
      AND canvas_private.revision_visible(p_site,p_canvas,p_version)
      AND EXISTS(SELECT FROM public.canvas_site_features f WHERE f.site_id=p_site AND f.media_enabled);
$$;

CREATE OR REPLACE FUNCTION public.canvas_media_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;s canvas_private.verified_sources;pos int;
BEGIN
  SELECT q.* INTO j FROM canvas_private.media_jobs q JOIN public.canvas_site_features f ON f.site_id=q.site_id
    WHERE f.media_enabled AND ((q.status='processing' AND q.expires<clock_timestamp()) OR (q.status='queued'
      AND NOT EXISTS(SELECT FROM canvas_private.media_jobs live WHERE live.site_id=q.site_id AND live.status='processing')))
    ORDER BY q.created_at,q.id LIMIT 1 FOR UPDATE OF f,q SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS(SELECT FROM canvas_private.media_windows WHERE job_id=j.id AND status IN ('unknown','dispatching')) THEN
    UPDATE canvas_private.media_windows SET status='unknown' WHERE job_id=j.id AND status='dispatching';
    PERFORM canvas_private.stop_job(j.id,'blocked','unknown_outcome'); RETURN NULL;
  END IF;
  IF NOT canvas_private.job_allowed(j) OR j.attempts>=3 THEN PERFORM canvas_private.stop_job(j.id,'blocked','admission_unavailable'); RETURN NULL; END IF;
  SELECT * INTO STRICT s FROM canvas_private.verified_sources WHERE (site_id,asset_id,digest)=(j.site_id,j.asset_id,j.digest);
  UPDATE canvas_private.media_jobs SET status='processing',attempts=attempts+1,lease=gen_random_uuid(),expires=clock_timestamp()+interval '8 minutes'
    WHERE id=j.id RETURNING * INTO j;
  SELECT coalesce(max(to_ms),0) INTO pos FROM canvas_private.media_windows WHERE job_id=j.id AND status IN ('complete','silent');
  RETURN jsonb_build_object('id',j.id,'lease',j.lease,'site_id',j.site_id,'asset_id',j.asset_id,'key',s.object_key,'mime',s.mime,'digest',s.digest,'bytes',s.bytes,
    'profile',j.profile,'next_ms',pos,'probed',j.duration IS NOT NULL);
END; $$;

COMMENT ON COLUMN public.canvas_site_features.editor_enabled IS 'Legacy compatibility only. Editor access follows current workspace authorization.';
NOTIFY pgrst,'reload schema';
COMMIT;
