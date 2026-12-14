BEGIN;

CREATE FUNCTION canvas_private.positive_int(p_value jsonb,p_max integer DEFAULT 2147483647)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN jsonb_typeof(p_value)='number' AND p_value::text ~ '^[1-9][0-9]{0,9}$'
    THEN p_value::text::bigint<=p_max ELSE false END;
$$;

-- No caller-supplied scope, grants, actor attribution, hashes, storage paths,
-- counters or agent identity. PostgREST is not a trusted validator.
CREATE FUNCTION canvas_private.validate_command(p jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE action text := p->>'action'; required text[]; allowed text[]; item jsonb; k text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN 'invalid_input'; END IF;
  IF octet_length(p::text)>2097152 THEN RETURN 'payload_too_large'; END IF;
  CASE action
    WHEN 'create' THEN required:=ARRAY['title',CASE WHEN p?'template' THEN 'template' ELSE 'html' END];
    WHEN 'replace' THEN required:=ARRAY['canvas_id','expected_version','html'];
    WHEN 'patch' THEN required:=ARRAY['canvas_id','expected_version','changes'];
    WHEN 'clone_version' THEN required:=ARRAY['canvas_id','version','title'];
    WHEN 'restore_version' THEN required:=ARRAY['canvas_id','version','expected_version'];
    WHEN 'rename' THEN required:=ARRAY['canvas_id','expected_version','title'];
    WHEN 'archive','unarchive' THEN required:=ARRAY['canvas_id','expected_version'];
    ELSE RETURN 'invalid_input';
  END CASE;
  allowed:=required || ARRAY['action','summary'];
  IF action='create' AND p?'template' THEN allowed:=allowed || ARRAY['width','height','duration_ms','fps']; END IF;
  IF NOT (p ?& required) OR (p-allowed)<>'{}'::jsonb THEN RETURN 'invalid_input'; END IF;
  IF p?'canvas_id' AND (jsonb_typeof(p->'canvas_id')<>'string' OR
    (p->>'canvas_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN RETURN 'invalid_input'; END IF;
  IF p?'summary' AND (jsonb_typeof(p->'summary')<>'string' OR length(p->>'summary')>500) THEN RETURN 'invalid_input'; END IF;
  IF p?'title' AND (jsonb_typeof(p->'title')<>'string' OR length(btrim(p->>'title',E' \t\r\n')) NOT BETWEEN 1 AND 200) THEN RETURN 'invalid_input'; END IF;
  IF p?'html' THEN
    IF jsonb_typeof(p->'html')<>'string' THEN RETURN 'invalid_input'; END IF;
    IF octet_length(convert_to(p->>'html','UTF8'))>262144 THEN RETURN 'payload_too_large'; END IF;
  END IF;
  IF p?'template' AND (p->'template')<>'"starter@1"'::jsonb THEN RETURN 'invalid_input'; END IF;
  FOREACH k IN ARRAY ARRAY['width','height','duration_ms','expected_version','version'] LOOP
    IF p?k AND NOT canvas_private.positive_int(p->k,CASE k WHEN 'width' THEN 16384 WHEN 'height' THEN 16384
      WHEN 'duration_ms' THEN 7200000 ELSE 2147483647 END) THEN RETURN 'invalid_input'; END IF;
  END LOOP;
  IF p?'fps' AND (NOT canvas_private.positive_int(p->'fps') OR
    NOT (p->'fps' IN ('24'::jsonb,'25'::jsonb,'30'::jsonb,'60'::jsonb))) THEN RETURN 'invalid_input'; END IF;
  IF p?'changes' THEN
    IF jsonb_typeof(p->'changes')<>'array' THEN RETURN 'invalid_input'; END IF;
    IF jsonb_array_length(p->'changes') NOT BETWEEN 1 AND 100 THEN RETURN 'invalid_input'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(p->'changes') LOOP
      IF jsonb_typeof(item)<>'object' OR NOT (item ?& ARRAY['old_text','new_text']) OR
        (item-ARRAY['old_text','new_text'])<>'{}'::jsonb OR jsonb_typeof(item->'old_text')<>'string'
        OR jsonb_typeof(item->'new_text')<>'string' OR (item->>'old_text')='' THEN RETURN 'invalid_input'; END IF;
      IF greatest(octet_length(convert_to(item->>'old_text','UTF8')),octet_length(convert_to(item->>'new_text','UTF8')))>262144
        THEN RETURN 'payload_too_large'; END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END; $$;

CREATE FUNCTION canvas_private.starter(p jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT format($html$<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>%1$s</title></head>
<body><main class="cv-stage" data-cv-runtime="1" data-width="%2$s" data-height="%3$s" data-duration-ms="%4$s" data-fps="%5$s">
  <div class="cv-layer cv-box" data-layer-id="backdrop" data-name="Background" style="--x:0px;--y:0px;--w:%2$spx;--h:%3$spx;background:#18302c"></div>
  <h1 class="cv-layer cv-text" data-layer-id="headline" data-name="Headline" data-in="0" data-out="%4$s" style="--x:%6$spx;--y:%7$spx;--w:%8$spx;--h:%9$spx;color:white;font-size:%10$spx">%1$s</h1>
</main></body></html>$html$,replace(replace(replace(btrim(p->>'title',E' \t\r\n'),'&','&amp;'),'<','&lt;'),'>','&gt;'),
    w,h,d,f,greatest(w/16,0),greatest(h/3,0),greatest(w*7/8,1),greatest(h/4,1),greatest(h/12,1))
  FROM (SELECT coalesce((p->>'width')::integer,1920) w,coalesce((p->>'height')::integer,1080) h,
    coalesce((p->>'duration_ms')::integer,5000) d,coalesce((p->>'fps')::integer,30) f) cfg;
$$;

-- Conservative display hints ONLY, never capabilities or render instructions.
-- Recognize canonical explicitly quoted helper attributes in one stage tag.
-- Custom/ambiguous markup remains exact source, with nullable hints.
CREATE FUNCTION canvas_private.source_hints(p_html text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE tag text; n integer; rv text; w text; h text; d text;
BEGIN
  SELECT count(*),min(m[1]) INTO n,tag FROM regexp_matches(p_html,
    '<([a-zA-Z][a-zA-Z0-9:-]*[[:space:]][^<>]*?[[:space:]]?class[[:space:]]*=[[:space:]]*["''][^"''<>]*\mcv-stage\M[^"''<>]*["''][^<>]*)>','gi') m;
  IF n<>1 THEN RETURN '{}'::jsonb; END IF;
  rv:=substring(tag FROM '[[:space:]]data-cv-runtime=["'']([a-zA-Z0-9_.-]{1,64})["'']');
  IF rv IS DISTINCT FROM '1' THEN RETURN jsonb_build_object('runtime_version',rv); END IF;
  w:=substring(tag FROM '[[:space:]]data-width=["'']([1-9][0-9]{0,4})["'']');
  h:=substring(tag FROM '[[:space:]]data-height=["'']([1-9][0-9]{0,4})["'']');
  d:=substring(tag FROM '[[:space:]]data-duration-ms=["'']([1-9][0-9]{0,6})["'']');
  RETURN jsonb_build_object('runtime_version',rv,'width',CASE WHEN w::int<=16384 THEN w::int END,
    'height',CASE WHEN h::int<=16384 THEN h::int END,'duration_ms',CASE WHEN d::int<=7200000 THEN d::int END);
END; $$;

CREATE FUNCTION canvas_private.command_cap(p_action text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_action IN ('create','clone_version') THEN 'insert' WHEN p_action IN ('archive','unarchive') THEN 'delete'
    WHEN p_action IN ('replace','patch','restore_version','rename') THEN 'update' END;
$$;

-- The later media migration replaces this in-transaction hook. Until then do
-- not acknowledge newly authored attachment bindings. Never fetch external HTML URLs.
CREATE FUNCTION canvas_private.commit_pins(p_site_id uuid,p_canvas_id uuid,p_version integer,p_source_html text,
  p_base_canvas_id uuid,p_base_version integer,p_copy boolean) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF p_source_html ~* '[[:space:]]data-(font-)?asset-id[[:space:]]*=' THEN
    RAISE EXCEPTION USING ERRCODE='CV001', MESSAGE='asset_unavailable'; END IF;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.positive_int(jsonb,integer),canvas_private.validate_command(jsonb),canvas_private.starter(jsonb),
  canvas_private.source_hints(text),canvas_private.command_cap(text),canvas_private.commit_pins(uuid,uuid,integer,text,uuid,integer,boolean)
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;