BEGIN;
SET LOCAL lock_timeout = '5s';

-- A prepare reserves an operation key briefly, not a revision, journal entry,
-- byte quota, asset grant or billable job. Never store HTML, commands or JWTs
-- here. SQL NULL = waiting; JSON null = the parser rejected these exact bytes.
CREATE TABLE canvas_private.binding_prepares (
  site_id uuid NOT NULL REFERENCES public.canvas_site_features(site_id) ON DELETE CASCADE,
  actor_id uuid NOT NULL, operation_id uuid NOT NULL,
  input_hash bytea NOT NULL CHECK (octet_length(input_hash)=32),
  source_hash bytea NOT NULL CHECK (octet_length(source_hash)=32),
  command text NOT NULL CHECK (command IN ('create','replace','patch')), target_id uuid,
  expires_at timestamptz NOT NULL, bindings jsonb,
  PRIMARY KEY (site_id,actor_id,operation_id),
  CHECK ((command='create')=(target_id IS NULL))
);
ALTER TABLE canvas_private.binding_prepares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON canvas_private.binding_prepares FROM PUBLIC,anon,authenticated,service_role,canvas_source_attester,canvas_media_worker;

-- Only the fixed, bounded parser DTO may enter pending storage. No extra keys
-- (paths, raw source, payer, MIME, etc.). The distinct-asset cap is still a
-- journaled command quota at commit; malformed transport data is not a verdict.
CREATE FUNCTION canvas_private.valid_bindings(items jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE m jsonb; required text[] := ARRAY['id','kind','layer','a','b','o'];
BEGIN
  IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(items)>512 OR octet_length(items::text)>196608 THEN RETURN false; END IF;
  FOR m IN SELECT value FROM jsonb_array_elements(items) LOOP
    IF jsonb_typeof(m)<>'object' THEN RETURN false; END IF;
    IF NOT (m ?& required) OR m-required<>'{}'::jsonb
      OR jsonb_typeof(m->'id')<>'string' OR (m->>'id') COLLATE "C" !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR jsonb_typeof(m->'layer')<>'string' OR (m->>'layer') COLLATE "C" !~ '^[A-Za-z0-9_-]{1,128}$'
      OR jsonb_typeof(m->'kind')<>'string' OR (m->>'kind') NOT IN ('font','image','svg','audio','video','file')
      OR jsonb_typeof(m->'a')<>'number' OR (m->>'a') !~ '^[0-9]{1,8}$'
      OR jsonb_typeof(m->'b')<>'number' OR (m->>'b') !~ '^[0-9]{1,8}$'
      OR jsonb_typeof(m->'o')<>'number' OR (m->>'o') !~ '^[0-9]{1,8}$' THEN RETURN false; END IF;
    IF (m->>'a')::integer >= (m->>'b')::integer OR (m->>'b')::integer>7200000 OR (m->>'o')::integer>86400000 THEN RETURN false; END IF;
  END LOOP;
  RETURN NOT EXISTS (SELECT FROM jsonb_array_elements(items) x GROUP BY x->>'layer' HAVING count(*)>1);
END; $$;
REVOKE ALL ON FUNCTION canvas_private.valid_bindings(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.canvas_attest_bindings(p_actor uuid,p_site_id uuid,p_operation_id uuid,p_digest text,p_input_hash text,p_bindings jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE verdict jsonb := coalesce(p_bindings,'null'::jsonb); pending canvas_private.binding_prepares;
BEGIN
  IF p_digest IS NULL OR p_digest COLLATE "C" !~ '^[0-9a-f]{64}$' OR p_input_hash IS NULL OR p_input_hash COLLATE "C" !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  SELECT * INTO pending FROM canvas_private.binding_prepares b
    WHERE (b.site_id,b.actor_id,b.operation_id,b.source_hash,b.input_hash)=(p_site_id,p_actor,p_operation_id,decode(p_digest,'hex'),decode(p_input_hash,'hex'))
    FOR UPDATE;
  IF NOT FOUND OR pending.expires_at<=clock_timestamp() THEN RETURN false; END IF;
  IF verdict<>'null'::jsonb AND NOT canvas_private.valid_bindings(verdict) THEN RETURN false; END IF;
  IF pending.bindings IS NOT NULL THEN RETURN pending.bindings=verdict; END IF;
  UPDATE canvas_private.binding_prepares SET bindings=verdict WHERE (site_id,actor_id,operation_id)=(p_site_id,p_actor,p_operation_id)
    AND expires_at>clock_timestamp();
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.canvas_attest_bindings(uuid,uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,canvas_media_worker;
GRANT EXECUTE ON FUNCTION public.canvas_attest_bindings(uuid,uuid,uuid,text,text,jsonb) TO canvas_source_attester;

-- No legacy writer/parser alongside the new one. Only the command owner may
-- pass a manifest to the pin writer. A SQL NULL manifest means an explicitly
-- requested metadata copy, never a fallback from a missing attestation.
DROP FUNCTION canvas_private.apply_command(uuid,jsonb);
DROP FUNCTION canvas_private.commit_pins(uuid,uuid,integer,text,uuid,integer,boolean);
DROP FUNCTION canvas_private.binding_manifest(text);
DROP FUNCTION canvas_private.binding_attr(xml,text);

CREATE FUNCTION canvas_private.commit_pins(p_site_id uuid,p_canvas_id uuid,p_version integer,p_manifest jsonb,
  p_base_canvas_id uuid,p_base_version integer) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m jsonb; asset uuid; src canvas_private.verified_sources; prev canvas_private.canvas_revision_assets;
  j uuid; f boolean; active_profile jsonb; kind text;
BEGIN
  IF p_manifest IS NULL THEN
    INSERT INTO canvas_private.canvas_revision_assets SELECT p_site_id,p_canvas_id,p_version,asset_id,digest,object_id,object_version FROM canvas_private.canvas_revision_assets
      WHERE (site_id,canvas_id,version)=(p_site_id,p_base_canvas_id,p_base_version);
    INSERT INTO canvas_private.media_layers SELECT p_canvas_id,p_version,layer_id,asset_id,job_id,clip_in,clip_out,media_offset FROM canvas_private.media_layers
      WHERE (canvas_id,version)=(p_base_canvas_id,p_base_version);
    RETURN;
  END IF;
  IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_manifest) x)>100 THEN RAISE EXCEPTION USING ERRCODE='CV002',MESSAGE='quota_exceeded'; END IF;
  SELECT media_enabled INTO f FROM public.canvas_site_features WHERE site_id=p_site_id;
  active_profile:=canvas_private.processing_profile(p_site_id);
  FOR m IN SELECT * FROM jsonb_array_elements(p_manifest) LOOP
    asset:=(m->>'id')::uuid; kind:=m->>'kind';
    SELECT * INTO prev FROM canvas_private.canvas_revision_assets WHERE (canvas_id,version,asset_id)=(p_base_canvas_id,p_base_version,asset);
    SELECT * INTO src FROM canvas_private.checked_source(p_site_id,asset);
    IF NOT FOUND OR (prev.asset_id IS NOT NULL AND (src.digest,src.object_id,src.object_version) IS DISTINCT FROM (prev.digest,prev.object_id,prev.object_version)) OR NOT(CASE kind WHEN 'font' THEN src.mime IN ('font/woff','font/woff2')
      WHEN 'svg' THEN src.mime='image/svg+xml' WHEN 'image' THEN src.mime IN ('image/jpeg','image/gif','image/png','image/webp')
      WHEN 'video' THEN starts_with(src.mime,'video/') WHEN 'audio' THEN starts_with(src.mime,'audio/') WHEN 'file' THEN true ELSE false END) THEN
      RAISE EXCEPTION USING ERRCODE='CV001',MESSAGE='asset_unavailable'; END IF;
    INSERT INTO canvas_private.canvas_revision_assets VALUES (p_site_id,p_canvas_id,p_version,asset,src.digest,src.object_id,src.object_version) ON CONFLICT DO NOTHING;
    IF kind NOT IN ('video','audio') THEN CONTINUE; END IF;
    j:=NULL;
    IF f THEN
      INSERT INTO canvas_private.media_jobs(site_id,asset_id,digest,actor,canvas_id,version,profile,status)
        VALUES(p_site_id,asset,src.digest,auth.uid(),p_canvas_id,p_version,active_profile,'queued') ON CONFLICT DO NOTHING;
      SELECT id INTO STRICT j FROM canvas_private.media_jobs WHERE (site_id,asset_id,digest,pipeline,profile)=(p_site_id,asset,src.digest,1,active_profile);
    END IF;
    INSERT INTO canvas_private.media_layers VALUES(p_canvas_id,p_version,m->>'layer',asset,j,(m->>'a')::int,(m->>'b')::int,(m->>'o')::int);
  END LOOP;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.commit_pins(uuid,uuid,integer,jsonb,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;

-- Patches can return stored bytes in an ephemeral challenge. The command
-- owner must take the row lock, but unlike that owner the existing source
-- reader inherits authenticated RLS and does not own either Canvas table.
-- Respect restrictive policies on *both* the Canvas and its selected version.
GRANT CREATE ON SCHEMA canvas_private TO canvas_source_reader;
CREATE FUNCTION canvas_private.visible_command_base(p_site uuid,p_canvas uuid,p_version integer)
RETURNS SETOF public.canvas_versions LANGUAGE sql STABLE SECURITY DEFINER SET row_security=on SET search_path='' AS $$
  SELECT v.* FROM public.canvas_versions v JOIN public.canvases c ON (c.site_id,c.id)=(v.site_id,v.canvas_id)
    WHERE (v.site_id,v.canvas_id,v.version)=(p_site,p_canvas,p_version);
$$;
ALTER FUNCTION canvas_private.visible_command_base(uuid,uuid,integer) OWNER TO canvas_source_reader;
REVOKE ALL ON FUNCTION canvas_private.visible_command_base(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;

-- The pin table is private; its presence is not permission to read that
-- revision. Check both resource tables under the actor's authenticated RLS
-- without returning the potentially large source_html to a pin-only reader.
CREATE FUNCTION canvas_private.revision_visible(p_site uuid,p_canvas uuid,p_version integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET row_security=on SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.canvas_versions v JOIN public.canvases c ON (c.site_id,c.id)=(v.site_id,v.canvas_id)
    WHERE (v.site_id,v.canvas_id,v.version)=(p_site,p_canvas,p_version));
$$;
ALTER FUNCTION canvas_private.revision_visible(uuid,uuid,integer) OWNER TO canvas_source_reader;
REVOKE CREATE ON SCHEMA canvas_private FROM canvas_source_reader;
REVOKE ALL ON FUNCTION canvas_private.revision_visible(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role,canvas_source_attester,canvas_media_worker;

CREATE OR REPLACE FUNCTION public.canvas_asset_pin(p_site_id uuid,p_canvas_id uuid,p_version int,p_asset_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce((SELECT jsonb_build_object('digest',s.digest,'bytes',s.bytes,'mime',s.mime,'ext',split_part(split_part(s.object_key,'/',3),'.',2))
    FROM canvas_private.canvas_revision_assets r JOIN canvas_private.checked_source(p_site_id,p_asset_id) s ON (s.digest,s.object_id,s.object_version)=(r.digest,r.object_id,r.object_version)
    WHERE (r.site_id,r.canvas_id,r.version,r.asset_id)=(p_site_id,p_canvas_id,p_version,p_asset_id) AND canvas_private.can_row(p_site_id,p_canvas_id,'select')
      AND canvas_private.revision_visible(p_site_id,p_canvas_id,p_version)),canvas_private.failure('not_found'));
$$;
-- References and frames call read_layer for the requested revision. Claim,
-- Storage and lease stages call it via job_allowed for the original job actor
-- and revision, not whichever visible copy now shares this job.
CREATE OR REPLACE FUNCTION canvas_private.read_layer(p_site uuid,p_canvas uuid,p_version int,p_layer text) RETURNS SETOF canvas_private.media_layers
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT l.* FROM canvas_private.media_layers l JOIN canvas_private.canvas_revision_assets r USING(canvas_id,version,asset_id)
    JOIN canvas_private.checked_source(p_site,l.asset_id) s ON (s.digest,s.object_id,s.object_version)=(r.digest,r.object_id,r.object_version)
    WHERE (r.site_id,l.canvas_id,l.version,l.layer_id)=(p_site,p_canvas,p_version,p_layer) AND canvas_private.can_row(p_site,p_canvas,'select')
      AND canvas_private.revision_visible(p_site,p_canvas,p_version)
      AND EXISTS(SELECT FROM public.canvas_site_features f WHERE f.site_id=p_site AND f.editor_enabled AND f.media_enabled);
$$;

-- Only execute_command may supply a producer. Never derive it from a GUC,
-- JWT role, stored HTML, operation key or caller-modifiable command field.
CREATE FUNCTION canvas_private.apply_command(p_site_id uuid,p_operation_id uuid,p_input_hash bytea,p jsonb,p_producer text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  action text := p->>'action'; target uuid := (p->>'canvas_id')::uuid;
  expected integer := (p->>'expected_version')::integer; requested integer := (p->>'version')::integer;
  c public.canvases%ROWTYPE; base public.canvas_versions%ROWTYPE;
  body text; nm text; template_name text; hints jsonb; raw_bytes bytea; num_bytes integer; source_hash bytea;
  item jsonb; old_text text; pos integer; changed boolean := true; new_canvas boolean := action IN ('create','clone_version');
  new_id uuid; new_version integer; archived timestamptz; ts timestamptz := clock_timestamp();
  new_title text := btrim(p->>'title',E' \t\r\n'); projected_bytes bigint;
  actor uuid := auth.uid(); manifest jsonb; pending canvas_private.binding_prepares;
BEGIN
  IF target IS NOT NULL THEN
    SELECT * INTO STRICT c FROM public.canvases WHERE (site_id,id)=(p_site_id,target) FOR UPDATE;
    IF expected IS NOT NULL AND c.head_version<>expected THEN RETURN jsonb_build_object('error',
      jsonb_build_object('code','version_conflict','current_version',c.head_version)); END IF;
    IF c.archived_at IS NOT NULL AND action NOT IN ('archive','unarchive','clone_version') THEN
      RETURN canvas_private.failure('archived'); END IF;
    SELECT * INTO base FROM canvas_private.visible_command_base(p_site_id,target,coalesce(requested,c.head_version));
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
        IF pos=0 OR strpos(substr(body,pos+1) COLLATE "C",old_text)>0 THEN RETURN canvas_private.failure('patch_conflict'); END IF;
        body:=overlay(body PLACING item->>'new_text' FROM pos FOR length(old_text));
        IF octet_length(convert_to(body,'UTF8'))>262144 THEN RETURN canvas_private.failure('payload_too_large'); END IF;
      END LOOP;
    WHEN 'rename' THEN nm:=new_title;
    WHEN 'clone_version' THEN nm:=new_title; archived:=NULL;
    WHEN 'archive' THEN archived:=coalesce(c.archived_at,ts);
    WHEN 'unarchive' THEN archived:=NULL;
    WHEN 'restore_version' THEN NULL;
    ELSE RAISE EXCEPTION 'Unexpected Canvas command';
  END CASE;
  IF NOT new_canvas AND action<>'restore_version' THEN
    changed:=body COLLATE "C" IS DISTINCT FROM base.source_html COLLATE "C" OR nm COLLATE "C" IS DISTINCT FROM c.title COLLATE "C"
      OR archived IS DISTINCT FROM c.archived_at;
  END IF;
  new_version:=CASE WHEN new_canvas THEN 1 WHEN changed THEN c.head_version+1 ELSE c.head_version END;
  IF changed THEN
    raw_bytes:=convert_to(body,'UTF8'); num_bytes:=octet_length(raw_bytes);
    IF num_bytes>262144 THEN RETURN canvas_private.failure('payload_too_large'); END IF;
    source_hash:=sha256(raw_bytes);
    IF action IN ('create','replace','patch') THEN
      manifest:='[]'::jsonb;
      -- HTML attribute names are ASCII case-insensitive. This test only gates
      -- the parser, including false positives in inert text; it proves no pin.
      IF body COLLATE "C" ~* 'data-(font-)?asset-id' THEN
        SELECT * INTO pending FROM canvas_private.binding_prepares b
          WHERE (b.site_id,b.actor_id,b.operation_id)=(p_site_id,actor,p_operation_id) FOR UPDATE;
        IF NOT FOUND THEN
          -- All inserts and expiry cleanup hold the per-site command fence.
          IF (SELECT count(*) FROM canvas_private.binding_prepares WHERE site_id=p_site_id)>=64
            OR (SELECT count(*) FROM canvas_private.binding_prepares WHERE (site_id,actor_id)=(p_site_id,actor))>=8 THEN
            RETURN canvas_private.failure('quota_exceeded'); END IF;
          INSERT INTO canvas_private.binding_prepares(site_id,actor_id,operation_id,input_hash,source_hash,command,target_id,expires_at)
            VALUES(p_site_id,actor,p_operation_id,p_input_hash,source_hash,action,target,clock_timestamp()+interval '2 minutes');
        ELSIF (pending.input_hash,pending.source_hash) IS DISTINCT FROM (p_input_hash,source_hash) THEN
          RETURN canvas_private.failure('operation_mismatch');
        ELSIF pending.expires_at<=clock_timestamp() THEN
          UPDATE canvas_private.binding_prepares SET bindings=NULL,expires_at=clock_timestamp()+interval '2 minutes'
            WHERE (site_id,actor_id,operation_id)=(p_site_id,actor,p_operation_id);
          pending.bindings:=NULL;
        END IF;
        IF pending.bindings IS NULL THEN
          RETURN jsonb_build_object('binding_required',jsonb_build_object('html',body,'sha256',encode(source_hash,'hex'),'input_hash',encode(p_input_hash,'hex')));
        ELSIF pending.bindings='null'::jsonb THEN RETURN canvas_private.failure('invalid_binding'); END IF;
        manifest:=pending.bindings;
      END IF;
      hints:=canvas_private.source_hints(body);
    ELSE hints:=jsonb_build_object('width',base.width,'height',base.height,'duration_ms',base.duration_ms,'runtime_version',base.runtime_version);
    END IF;
    projected_bytes:=num_bytes+octet_length(nm)+coalesce(octet_length(p->>'summary'),0)+512;
    INSERT INTO canvas_private.site_usage(site_id) VALUES (p_site_id) ON CONFLICT DO NOTHING;
    UPDATE canvas_private.site_usage u SET canvas_count=u.canvas_count+new_canvas::int,history_bytes=u.history_bytes+projected_bytes
      WHERE u.site_id=p_site_id AND (NOT new_canvas OR u.canvas_count<10000) AND u.history_bytes+projected_bytes<=268435456;
    IF NOT FOUND THEN RETURN canvas_private.failure('quota_exceeded'); END IF;
    new_id:=CASE WHEN new_canvas THEN gen_random_uuid() ELSE c.id END;
    IF new_canvas THEN
      INSERT INTO public.canvases(id,site_id,created_by_user_id,created_at,updated_at,title,head_version,width,height,duration_ms,
        source_canvas_id,source_version) VALUES (new_id,p_site_id,auth.uid(),ts,ts,nm,new_version,(hints->>'width')::int,
          (hints->>'height')::int,(hints->>'duration_ms')::int,target,requested);
    END IF;
    INSERT INTO public.canvas_versions(site_id,canvas_id,version,created_at,created_by_user_id,producer,change_kind,summary,
      title,source_html,sha256,bytes,width,height,duration_ms,runtime_version,template)
      VALUES (p_site_id,new_id,new_version,ts,auth.uid(),p_producer,action,p->>'summary',nm,body,encode(source_hash,'hex'),
        num_bytes,(hints->>'width')::int,(hints->>'height')::int,(hints->>'duration_ms')::int,hints->>'runtime_version',template_name);
    PERFORM canvas_private.commit_pins(p_site_id,new_id,new_version,manifest,target,base.version);
    IF NOT new_canvas THEN UPDATE public.canvases SET head_version=new_version,title=nm,updated_at=ts,archived_at=archived,
      width=(hints->>'width')::int,height=(hints->>'height')::int,duration_ms=(hints->>'duration_ms')::int WHERE id=new_id;
    END IF;
  ELSE new_id:=c.id;
  END IF;
  RETURN jsonb_build_object('saved',true,'changed',changed,'canvas_id',new_id,'version',new_version,
    'editor_path',format('/canvas/%s?version=%s',new_id,new_version));
EXCEPTION
  -- Roll back the whole revision including usage, pins and outbox, then let
  -- canvas_command journal this known business outcome with its operation key.
  WHEN SQLSTATE 'CV001' THEN RETURN canvas_private.failure('asset_unavailable');
  WHEN SQLSTATE 'CV002' THEN RETURN canvas_private.failure('quota_exceeded');
END; $$;
REVOKE ALL ON FUNCTION canvas_private.apply_command(uuid,uuid,bytea,jsonb,text) FROM PUBLIC,anon,authenticated,service_role,canvas_source_attester,canvas_media_worker,screen_turn_runtime;

CREATE FUNCTION canvas_private.execute_command(p_site_id uuid,p_operation_id uuid,p_command jsonb,p_request_id uuid,p_step integer) RETURNS jsonb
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
  -- Preserve the screen writer's shared rollout lock (no lock upgrade).
  -- A per-site transaction fence also works on the very first write, when no
  -- usage row exists. No external parser runs while this fence is held.
  PERFORM FROM public.canvas_site_features WHERE site_id=p_site_id AND editor_enabled FOR SHARE;
  IF NOT FOUND THEN RETURN canvas_private.failure('forbidden'); END IF;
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
REVOKE ALL ON FUNCTION canvas_private.execute_command(uuid,uuid,jsonb,uuid,integer) FROM PUBLIC,anon,authenticated,service_role,canvas_source_attester,canvas_media_worker;
GRANT EXECUTE ON FUNCTION canvas_private.execute_command(uuid,uuid,jsonb,uuid,integer) TO screen_turn_runtime;

-- Replacing these two entry points preserves their existing owners and ACLs.
CREATE OR REPLACE FUNCTION public.canvas_command(p_site_id uuid,p_operation_id uuid,p_command jsonb) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
  SELECT canvas_private.execute_command(p_site_id,p_operation_id,p_command,NULL,NULL);
$$;

-- Keep scope verification in the NOBYPASSRLS screen_turn_runtime context.
CREATE OR REPLACE FUNCTION public.write_screen_canvas(p_site_id uuid,p_request_id uuid,p_step integer,p_operation_id uuid,p_command jsonb,p_owner text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET row_security=on SET search_path='' SET lock_timeout='3s' AS $$
DECLARE t screen_turn_private.turns; state jsonb; v integer; outp jsonb; old uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(concat(p_site_id,':',auth.uid(),':',p_request_id),91074));
  SELECT * INTO STRICT t FROM screen_turn_private.turns WHERE (site_id,actor,request_id)=(p_site_id,auth.uid(),p_request_id);
  IF t.owner_hash IS DISTINCT FROM encode(sha256(convert_to(p_owner,'UTF8')),'hex') OR EXISTS(
    SELECT FROM screen_turn_private.terminals x WHERE (x.site_id,x.actor,x.request_id)=(t.site_id,t.actor,t.request_id)) THEN RAISE insufficient_privilege; END IF;
  IF t.read_only OR t.started_at<now()-interval '5 minutes' OR t.screen NOT IN ('canvases','contentCreator','collection') OR
    (t.screen<>'collection' AND (coalesce(p_command->>'action','') NOT IN ('patch','replace') OR p_command->>'canvas_id' IS DISTINCT FROM t.resource_id::text)) OR
    (t.screen='collection' AND coalesce(p_command->>'action','') NOT IN ('patch','replace','create','restore_version','clone_version')) OR
    p_operation_id IS NULL OR p_step IS NULL OR p_step NOT BETWEEN 1 AND 10 THEN RAISE insufficient_privilege; END IF;
  PERFORM FROM public.remote_instances WHERE id=t.instance_id AND site_id=t.site_id AND NOT is_archived FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF t.node_id IS NOT NULL THEN
    PERFORM FROM public.instance_nodes WHERE id=t.node_id AND instance_id=t.instance_id AND site_id=t.site_id FOR SHARE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  END IF;
  PERFORM screen_turn_private.lock_rollout(p_site_id);
  state:=public.inspect_screen_turn(p_site_id,p_request_id);
  SELECT operation_id INTO old FROM screen_turn_private.effects WHERE (site_id,actor,request_id,step)=(p_site_id,auth.uid(),p_request_id,p_step);
  IF FOUND THEN
    IF old<>p_operation_id THEN RAISE invalid_parameter_value; END IF;
    RETURN canvas_private.execute_command(p_site_id,old,p_command,t.request_id,p_step);
  END IF;
  IF EXISTS(SELECT FROM screen_turn_private.effects WHERE (site_id,actor,request_id)=(p_site_id,auth.uid(),p_request_id) AND step>=p_step) OR
    (t.screen<>'collection' AND state->'receipt' <> 'null'::jsonb AND (state#>>'{receipt,saved}' IS DISTINCT FROM 'true' OR state#>>'{receipt,canvas_id}' IS DISTINCT FROM t.resource_id::text))
    THEN RAISE insufficient_privilege; END IF;
  v:=coalesce((state#>>'{receipt,version}')::integer,t.version);
  IF t.screen<>'collection' AND (p_command->>'expected_version')::integer IS DISTINCT FROM v THEN RAISE invalid_parameter_value; END IF;
  outp:=canvas_private.execute_command(p_site_id,p_operation_id,p_command,t.request_id,p_step);
  IF outp->'saved'='true'::jsonb THEN INSERT INTO screen_turn_private.effects VALUES(p_site_id,auth.uid(),p_request_id,p_step,p_operation_id); END IF;
  RETURN outp;
END; $$;

NOTIFY pgrst,'reload schema';
COMMIT;
