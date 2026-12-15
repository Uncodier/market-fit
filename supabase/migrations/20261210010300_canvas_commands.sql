BEGIN;

CREATE FUNCTION public.canvas_operation(p_site_id uuid,p_operation_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE journal public.canvas_operations%ROWTYPE;
BEGIN
  IF NOT canvas_private.site_can(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  SELECT * INTO journal FROM public.canvas_operations o
    WHERE (o.site_id,o.actor_id,o.operation_id)=(p_site_id,auth.uid(),p_operation_id);
  IF NOT FOUND OR NOT canvas_private.site_can(p_site_id,canvas_private.command_cap(journal.command))
    OR (journal.target_id IS NOT NULL AND NOT canvas_private.can_row(p_site_id,journal.target_id,'select'))
    OR (journal.result_id IS NOT NULL AND NOT canvas_private.can_row(p_site_id,journal.result_id,'select')) THEN
    RETURN canvas_private.failure('not_found'); END IF;
  RETURN journal.outcome;
END; $$;

-- Only called by canvas_command after current access and serialization. Return
-- business conflicts, but propagate unexpected errors (no invented receipt).
CREATE FUNCTION canvas_private.apply_command(p_site_id uuid,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  action text := p->>'action'; target uuid := (p->>'canvas_id')::uuid;
  expected integer := (p->>'expected_version')::integer; requested integer := (p->>'version')::integer;
  c public.canvases%ROWTYPE; base public.canvas_versions%ROWTYPE;
  body text; nm text; template_name text; hints jsonb; raw_bytes bytea; num_bytes integer;
  item jsonb; old_text text; pos integer; changed boolean := true; new_canvas boolean := action IN ('create','clone_version');
  new_id uuid; new_version integer; archived timestamptz; ts timestamptz := clock_timestamp();
  new_title text := btrim(p->>'title',E' \t\r\n'); projected_bytes bigint;
BEGIN
  IF target IS NOT NULL THEN
    SELECT * INTO STRICT c FROM public.canvases WHERE (site_id,id)=(p_site_id,target) FOR UPDATE;
    IF expected IS NOT NULL AND c.head_version<>expected THEN RETURN jsonb_build_object('error',
      jsonb_build_object('code','version_conflict','current_version',c.head_version)); END IF;
    IF c.archived_at IS NOT NULL AND action NOT IN ('archive','unarchive','clone_version') THEN
      RETURN canvas_private.failure('archived'); END IF;
    SELECT * INTO base FROM public.canvas_versions WHERE (site_id,canvas_id,version)=
      (p_site_id,target,coalesce(requested,c.head_version));
    IF NOT FOUND THEN RETURN canvas_private.failure('not_found'); END IF;
    body:=base.source_html; nm:=base.title; template_name:=base.template; archived:=c.archived_at;
  END IF;
  CASE action
    WHEN 'create' THEN
      nm:=new_title; template_name:=p->>'template';
      body:=CASE WHEN template_name='starter@1' THEN canvas_private.starter(p) ELSE p->>'html' END;
    WHEN 'replace' THEN body:=p->>'html';
    WHEN 'patch' THEN
      FOR item IN SELECT value FROM jsonb_array_elements(p->'changes') LOOP
        old_text:=item->>'old_text'; pos:=strpos(body COLLATE "C",old_text);
        -- Advance by one character, not by the length of the match: overlapping
        -- matches (e.g. 'aa' within 'aaa') are ambiguous too.
        IF pos=0 OR strpos(substr(body,pos+1) COLLATE "C",old_text)>0 THEN RETURN canvas_private.failure('patch_conflict'); END IF;
        body:=overlay(body PLACING item->>'new_text' FROM pos FOR length(old_text));
        IF octet_length(convert_to(body,'UTF8'))>262144 THEN RETURN canvas_private.failure('payload_too_large'); END IF;
      END LOOP;
    WHEN 'rename' THEN nm:=new_title;
    WHEN 'clone_version' THEN nm:=new_title; archived:=NULL;
    WHEN 'archive' THEN archived:=coalesce(c.archived_at,ts);
    WHEN 'unarchive' THEN archived:=NULL;
    WHEN 'restore_version' THEN NULL; -- always append the exact selected snapshot, even if it equals head
    ELSE RAISE EXCEPTION 'Unexpected Canvas command';
  END CASE;
  IF NOT new_canvas AND action<>'restore_version' THEN
    changed:=body COLLATE "C" IS DISTINCT FROM base.source_html COLLATE "C" OR nm COLLATE "C" IS DISTINCT FROM c.title COLLATE "C"
      OR archived IS DISTINCT FROM c.archived_at;
  END IF;
  new_id:=CASE WHEN new_canvas THEN gen_random_uuid() ELSE c.id END;
  new_version:=CASE WHEN new_canvas THEN 1 WHEN changed THEN c.head_version+1 ELSE c.head_version END;
  IF changed THEN
    raw_bytes:=convert_to(body,'UTF8'); num_bytes:=octet_length(raw_bytes);
    IF num_bytes>262144 THEN RETURN canvas_private.failure('payload_too_large'); END IF;
    IF action IN ('create','replace','patch') THEN hints:=canvas_private.source_hints(body);
    ELSE hints:=jsonb_build_object('width',base.width,'height',base.height,'duration_ms',base.duration_ms,'runtime_version',base.runtime_version);
    END IF;
    -- Include a conservative per-revision metadata charge, so even empty bodies
    -- have a bounded retention cost. Never prune customer history here.
    projected_bytes:=num_bytes+octet_length(nm)+coalesce(octet_length(p->>'summary'),0)+512;
    UPDATE canvas_private.site_usage u SET canvas_count=u.canvas_count+new_canvas::int,history_bytes=u.history_bytes+projected_bytes
      WHERE u.site_id=p_site_id AND (NOT new_canvas OR u.canvas_count<10000) AND u.history_bytes+projected_bytes<=268435456;
    IF NOT FOUND THEN RETURN canvas_private.failure('quota_exceeded'); END IF;
    IF new_canvas THEN
      INSERT INTO public.canvases(id,site_id,created_by_user_id,created_at,updated_at,title,head_version,width,height,duration_ms,
        source_canvas_id,source_version) VALUES (new_id,p_site_id,auth.uid(),ts,ts,nm,new_version,(hints->>'width')::int,
          (hints->>'height')::int,(hints->>'duration_ms')::int,target,requested);
    END IF;
    INSERT INTO public.canvas_versions(site_id,canvas_id,version,created_at,created_by_user_id,producer,change_kind,summary,
      title,source_html,sha256,bytes,width,height,duration_ms,runtime_version,template)
      VALUES (p_site_id,new_id,new_version,ts,auth.uid(),'editor',action,p->>'summary',nm,body,encode(sha256(raw_bytes),'hex'),
        num_bytes,(hints->>'width')::int,(hints->>'height')::int,(hints->>'duration_ms')::int,hints->>'runtime_version',template_name);
    PERFORM canvas_private.commit_pins(p_site_id,new_id,new_version,body,target,base.version,action NOT IN ('create','replace','patch'));
    IF NOT new_canvas THEN UPDATE public.canvases SET head_version=new_version,title=nm,updated_at=ts,archived_at=archived,
      width=(hints->>'width')::int,height=(hints->>'height')::int,duration_ms=(hints->>'duration_ms')::int WHERE id=new_id;
    END IF;
  END IF;
  RETURN jsonb_build_object('saved',true,'changed',changed,'canvas_id',new_id,'version',new_version,
    'editor_path',format('/canvas/%s?version=%s',new_id,new_version));
EXCEPTION
  -- The PL/pgSQL subtransaction rolls back all attempted writes, including
  -- asset pins/outbox and quota counters, before a known rejection is recorded.
  WHEN SQLSTATE 'CV001' THEN RETURN canvas_private.failure('asset_unavailable');
  WHEN SQLSTATE 'CV002' THEN RETURN canvas_private.failure('quota_exceeded');
END; $$;

CREATE FUNCTION public.canvas_command(p_site_id uuid,p_operation_id uuid,p_command jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE action text; cap text; target uuid; problem text; digest bytea; previous public.canvas_operations%ROWTYPE; outcome jsonb; actor uuid:=auth.uid();
BEGIN
  IF NOT canvas_private.site_can(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_operation_id IS NULL THEN RETURN canvas_private.failure('invalid_input'); END IF;
  problem:=canvas_private.validate_command(p_command);
  IF problem IS NOT NULL THEN RETURN canvas_private.failure(problem); END IF;
  action:=p_command->>'action'; cap:=canvas_private.command_cap(action); target:=(p_command->>'canvas_id')::uuid;
  IF NOT canvas_private.site_can(p_site_id,cap) THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF target IS NOT NULL AND NOT canvas_private.can_row(p_site_id,target,'select') THEN RETURN canvas_private.failure('not_found'); END IF;
  digest:=sha256(convert_to(p_command::text,'UTF8'));
  -- Lock order: rollout row, per-site usage/receipt fence, target Canvas, pins.
  -- The bounded per-site journal and quota share this short local transaction;
  -- there is no global lock, network call or storage upload while it is held.
  PERFORM 1 FROM public.canvas_site_features WHERE site_id=p_site_id AND editor_enabled FOR SHARE;
  IF NOT FOUND THEN RETURN canvas_private.failure('forbidden'); END IF;
  INSERT INTO canvas_private.site_usage(site_id) VALUES (p_site_id) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM canvas_private.site_usage WHERE site_id=p_site_id FOR UPDATE;
  IF NOT canvas_private.site_can(p_site_id,cap) THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF target IS NOT NULL AND NOT canvas_private.can_row(p_site_id,target,'select') THEN RETURN canvas_private.failure('not_found'); END IF;
  SELECT * INTO previous FROM public.canvas_operations o WHERE (o.site_id,o.actor_id,o.operation_id)=(p_site_id,actor,p_operation_id);
  IF FOUND THEN
    -- Recheck access to the original input and result BEFORE even revealing
    -- that a key was reused. A journaled not_found can also be an authorized
    -- outcome for an unavailable historical revision, not a permission check.
    IF NOT canvas_private.site_can(p_site_id,canvas_private.command_cap(previous.command))
      OR (previous.target_id IS NOT NULL AND NOT canvas_private.can_row(p_site_id,previous.target_id,'select'))
      OR (previous.result_id IS NOT NULL AND NOT canvas_private.can_row(p_site_id,previous.result_id,'select')) THEN
      RETURN canvas_private.failure('not_found'); END IF;
    IF previous.input_hash<>digest THEN RETURN canvas_private.failure('operation_mismatch'); END IF;
    RETURN previous.outcome;
  END IF;
  UPDATE canvas_private.site_usage SET operation_count=operation_count+1 WHERE site_id=p_site_id AND operation_count<200000;
  IF NOT FOUND THEN RETURN canvas_private.failure('quota_exceeded'); END IF;
  outcome:=canvas_private.apply_command(p_site_id,p_command);
  INSERT INTO public.canvas_operations(site_id,actor_id,operation_id,input_hash,command,target_id,result_id,result_version,outcome)
    VALUES (p_site_id,actor,p_operation_id,digest,action,target,(outcome->>'canvas_id')::uuid,(outcome->>'version')::integer,outcome);
  RETURN outcome;
END; $$;

REVOKE ALL ON FUNCTION public.canvas_operation(uuid,uuid),canvas_private.apply_command(uuid,jsonb),public.canvas_command(uuid,uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.canvas_operation(uuid,uuid),public.canvas_command(uuid,uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;