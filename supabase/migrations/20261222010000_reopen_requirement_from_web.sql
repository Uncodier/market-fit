-- Makinari. No backfill. Only an explicit transition from a reviewed state
-- can advance the scheduler generation. Never manufacture a Robots chat action.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only this narrow operation needs private session reads. The caller cannot
-- supply a runner, actor, generation, lease, budget or metadata patch.
CREATE FUNCTION public.reopen_requirement_from_web(
  p_id uuid, p_site_id uuid, p_source text, p_target text,
  p_updated_at timestamptz, p_completion text, p_build boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET lock_timeout = '3s' AS $$
DECLARE
  actor uuid := auth.uid();
  r public.requirements%ROWTYPE;
  h public.harness_requirement_runs%ROWTYPE;
  s public.harness_sessions%ROWTYPE;
  meta jsonb;
  generation integer := 0;
  changed_at timestamptz;
BEGIN
  IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR public.current_user_has_location_restrictions() IS NOT FALSE
    OR public.user_can(p_site_id,'update') IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('on-review','done','validated')
    OR p_target IS NULL OR p_target NOT IN ('backlog','in-progress')
    OR p_build IS NULL OR (p_build AND p_target <> 'in-progress') THEN
    RAISE EXCEPTION 'Invalid transition' USING ERRCODE='22023';
  END IF;

  SELECT * INTO r FROM public.requirements WHERE id=p_id AND site_id=p_site_id FOR UPDATE;
  IF NOT FOUND OR public.user_can(r.site_id,'update') IS NOT TRUE OR NOT (
    (r.user_id=actor AND public.site_user_has_effective_access(r.site_id,actor) IS TRUE)
    OR EXISTS (SELECT FROM public.sites WHERE id=r.site_id AND user_id=actor)
    OR EXISTS (SELECT FROM public.site_ownership WHERE site_id=r.site_id AND user_id=actor)
    OR EXISTS (SELECT FROM public.site_members WHERE site_id=r.site_id AND user_id=actor
      AND status='active' AND restrict_to_assigned_only IS FALSE AND role='admin'
      AND public.site_user_has_effective_access(r.site_id,actor) IS TRUE)
  ) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  IF r.status IS DISTINCT FROM p_source OR r.updated_at IS DISTINCT FROM p_updated_at
    OR r.completion_status IS DISTINCT FROM p_completion THEN
    RAISE EXCEPTION 'Stale requirement' USING ERRCODE='PT409';
  END IF;
  meta := coalesce(r.metadata,'{}'::jsonb);
  IF jsonb_typeof(meta)<>'object' OR meta ? 'execution_hold'
    OR coalesce(meta->>'user_paused','false')<>'false'
    OR coalesce(meta->>'customer_paused','false')<>'false'
    OR coalesce(meta->>'cron_paused','false')<>'false'
    OR r.cron_lock_active IS TRUE OR r.cron_lock_expires_at>clock_timestamp()
    OR EXISTS (SELECT FROM public.requirement_commands WHERE requirement_id=r.id AND applied_at IS NULL)
    OR EXISTS (SELECT FROM public.requirement_economic_pauses WHERE requirement_id=r.id)
    OR EXISTS (SELECT FROM public.instance_plans WHERE site_id=r.site_id AND status='paused'
      AND (metadata->>'requirement_id'=r.id::text OR instance_id::text IN
        (meta->>'runner_instance_id',meta->>'assistant_origin_instance_id'))) THEN
    RAISE EXCEPTION 'Execution unavailable' USING ERRCODE='PT423';
  END IF;
  IF meta ? 'requirement_execution_generation' THEN
    IF coalesce(meta->>'requirement_execution_generation','') !~ '^[0-9]{1,9}$' THEN
      RAISE EXCEPTION 'Invalid execution generation' USING ERRCODE='PT423';
    END IF;
    generation := (meta->>'requirement_execution_generation')::integer;
  END IF;
  -- Same lock order as cron. Never resume paused sessions through a higher
  -- generation. Leave all private state, including unknown-effect fences, intact.
  SELECT * INTO h FROM public.harness_requirement_runs WHERE requirement_id=r.id FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO s FROM public.harness_sessions WHERE id=h.session_id FOR UPDATE;
    IF NOT FOUND OR h.site_id IS DISTINCT FROM r.site_id OR h.generation IS DISTINCT FROM generation
      OR h.pause_reason IS NOT NULL OR h.next_run_at IS NOT NULL
      OR s.site_id IS DISTINCT FROM r.site_id OR s.user_id IS DISTINCT FROM r.user_id
      OR s.snapshot#>>'{request,requirementId}' IS DISTINCT FROM r.id::text
      OR s.snapshot->>'status' IS DISTINCT FROM 'completed' OR s.snapshot ? 'pending'
      OR s.lease_expires_at>clock_timestamp() OR s.sandbox_cleanup_token IS NOT NULL
      OR meta->>'runner_instance_id' IS NULL OR generation>=999999999 THEN
      RAISE EXCEPTION 'Execution unavailable' USING ERRCODE='PT423';
    END IF;
    meta := meta || jsonb_build_object('requirement_execution_generation', generation+1);
  END IF;
  IF meta->>'runner_instance_id' IS NOT NULL AND
    public.agent_requirement_runner_allowed(r.id,(meta->>'runner_instance_id')::uuid) IS NOT TRUE THEN
    RAISE EXCEPTION 'Runner unavailable' USING ERRCODE='PT423';
  END IF;
  changed_at := clock_timestamp();
  UPDATE public.requirements SET status=p_target, completion_status='pending', metadata=meta,
    cycle=CASE WHEN p_build THEN to_char(changed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE cycle END,
    updated_at=changed_at WHERE id=r.id RETURNING * INTO STRICT r;
  RETURN jsonb_build_object('id', r.id, 'status', r.status, 'completion_status', r.completion_status, 'updated_at', r.updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_requirement_from_web(uuid,uuid,text,text,timestamptz,text,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reopen_requirement_from_web(uuid,uuid,text,text,timestamptz,text,boolean) TO authenticated;

-- Normal edits use caller RLS. Do not send a stale lifecycle snapshot back
-- with editor content, including when Save precedes a Rebuild request.
CREATE FUNCTION public.save_requirement_draft_from_web(
  p_id uuid, p_site_id uuid, p_updated_at timestamptz, p_fields jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR public.user_can(p_site_id,'update') IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_fields->'workflow_nodes') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_fields->'workflow_connections') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_fields->'budget') IS NULL OR jsonb_typeof(p_fields->'budget') NOT IN ('null','number')
    OR (p_fields->>'budget')::numeric < 0
    OR EXISTS (SELECT FROM unnest(ARRAY['title','description','source','priority','instructions','type']) AS k
      WHERE jsonb_typeof(p_fields->k) IS DISTINCT FROM 'string') THEN
    RAISE EXCEPTION 'Invalid draft' USING ERRCODE='22023';
  END IF;
  UPDATE public.requirements AS r SET title=p_fields->>'title', description=p_fields->>'description',
    type=(p_fields->>'type')::public.requirement_type, priority=p_fields->>'priority',
    source=p_fields->>'source', instructions=p_fields->>'instructions', budget=(p_fields->>'budget')::numeric,
    metadata=coalesce(r.metadata,'{}'::jsonb) || jsonb_build_object(
      'workflow_nodes',p_fields->'workflow_nodes','workflow_connections',p_fields->'workflow_connections'),
    updated_at=clock_timestamp()
    WHERE r.id=p_id AND r.site_id=p_site_id AND r.updated_at=p_updated_at
      AND (r.metadata IS NULL OR jsonb_typeof(r.metadata)='object')
    RETURNING jsonb_build_object('id',r.id,'updated_at',r.updated_at) INTO result;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stale requirement' USING ERRCODE='PT409'; END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.save_requirement_draft_from_web(uuid,uuid,timestamptz,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_requirement_draft_from_web(uuid,uuid,timestamptz,jsonb) TO authenticated;
COMMIT;