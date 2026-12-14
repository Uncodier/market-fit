BEGIN;
SET LOCAL lock_timeout='5s';

-- HTML is not XML. For binding only, accept a conservative, balanced HTML
-- subset that round-trips through the XML parser (including the starter's
-- doctype/meta). Never search quoted strings/comments/scripts for layer tags,
-- resolve entities, or project a permissively repaired tree into paid work.
CREATE FUNCTION canvas_private.binding_attr(n xml,k text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT ((xpath('/*/@'||k,n))[1])::text $$;
CREATE FUNCTION canvas_private.binding_manifest(src text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE s text; tree xml; stages xml[];stage xml;el xml;items jsonb:='[]';ids text[]:='{}'; attrs text[];k text;
  layer text;kind text;cls text[];v text;d int;a int;b int;o int; n int:=0; m text[]; h text; w text;
BEGIN
  IF src !~* 'data-(font-)?asset-id' THEN RETURN items; END IF;
  s:=regexp_replace(src,'^[[:space:]]*<!doctype html>','','i');
  -- Strictly limit parser vocabulary/structure to avoid HTML insertion-mode,
  -- foreign-content, raw-text, duplicate and case-folding ambiguities. More
  -- complex markup stays source-only until an equivalent parser is available.
  IF s ~ '<[!?]' OR s ~ '<[^>]*<|<[^<>]*/>' THEN RAISE data_exception; END IF;
  s:=regexp_replace(s,'<meta charset="utf-8">','<meta charset="utf-8"/>','g');
  tree:=xmlparse(document s);
  IF cardinality(xpath('//*[namespace-uri()!=""]|//*[@*[namespace-uri()!=""]]',tree))<>0 OR
    cardinality(xpath('//*[not(self::html or self::head or self::title or self::meta or self::body or self::main or self::div or self::section or self::span or self::p or self::h1 or self::h2 or self::h3 or self::strong or self::b or self::i or self::em)]',tree))<>0 OR
    cardinality(xpath('//*[self::p or self::h1 or self::h2 or self::h3 or self::b or self::i or self::em or self::strong or self::span]//*[self::div or self::section or self::p or self::h1 or self::h2 or self::h3 or self::main]|//title/*|//meta/node()',tree))<>0 OR
    cardinality(xpath('//*[not(self::html or self::head or self::body)]//*[self::html or self::head or self::body or self::main]',tree))<>0 OR
    cardinality(xpath('//@*[name()!=translate(name(),"ABCDEFGHIJKLMNOPQRSTUVWXYZ","abcdefghijklmnopqrstuvwxyz")]',tree))<>0
    THEN RAISE data_exception; END IF;
  stages:=xpath('//*[contains(concat(" ",normalize-space(@class)," ")," cv-stage ")]',tree);
  IF cardinality(stages)<>1 OR cardinality(xpath('/html/body/main[contains(concat(" ",normalize-space(@class)," ")," cv-stage ")]|/main[contains(concat(" ",normalize-space(@class)," ")," cv-stage ")]',tree))<>1
    THEN RAISE data_exception; END IF;
  IF cardinality(xpath('/html',tree))=1 AND (cardinality(xpath('//body',tree))<>1 OR cardinality(xpath('//head',tree))>1 OR
    cardinality(xpath('/html/*[not(self::head or self::body)]|/html/head/*[not(self::meta or self::title)]|/html/body//*[self::head or self::body or self::html or self::title or self::meta]',tree))>0)
    THEN RAISE data_exception; END IF;
  stage:=stages[1];
  IF canvas_private.binding_attr(stage,'data-cv-runtime') IS DISTINCT FROM '1' THEN RAISE data_exception; END IF;
  IF EXISTS(SELECT FROM unnest(xpath('//@data-in|//@data-out|//@data-duration-ms|//@data-width|//@data-height|//@data-media-offset-ms',tree)) AS num(val) WHERE num.val::text !~ '^[0-9]{1,8}$') THEN RAISE data_exception; END IF;
  d:=canvas_private.binding_attr(stage,'data-duration-ms')::int; w:=canvas_private.binding_attr(stage,'data-width'); h:=canvas_private.binding_attr(stage,'data-height');
  IF d IS NULL OR d NOT BETWEEN 1 AND 7200000 OR w IS NULL OR w::int NOT BETWEEN 1 AND 16384 OR h IS NULL OR h::int NOT BETWEEN 1 AND 16384 OR
    coalesce(canvas_private.binding_attr(stage,'data-fps'),'30') NOT IN ('24','25','30','60') THEN RAISE data_exception; END IF;
  FOREACH el IN ARRAY xpath('/*/*[contains(concat(" ",normalize-space(@class)," ")," cv-layer ")]',stage) LOOP
    layer:=canvas_private.binding_attr(el,'data-layer-id');
    IF layer IS NULL OR layer!~'^[A-Za-z0-9_-]{1,128}$' OR layer=ANY(ids) OR cardinality(ids)>=512 THEN RAISE data_exception; END IF;
    ids:=array_append(ids,layer);
    cls:=regexp_split_to_array(canvas_private.binding_attr(el,'class'),'[[:space:]]+');
    SELECT array_agg(substr(c,4)) INTO attrs FROM unnest(cls) c WHERE c IN ('cv-text','cv-svg','cv-audio','cv-video','cv-html','cv-image','cv-box','cv-file');
    FOREACH k IN ARRAY ARRAY['data-asset-id','data-font-asset-id'] LOOP
      v:=canvas_private.binding_attr(el,k); IF v IS NULL THEN CONTINUE; END IF;
      IF v !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' OR cardinality(attrs) IS DISTINCT FROM 1 THEN RAISE data_exception; END IF;
      kind:=attrs[1];
      IF k='data-font-asset-id' THEN IF kind<>'text' THEN RAISE data_exception; END IF; kind:='font'; END IF;
      IF kind NOT IN ('font','svg','image','audio','video','file') THEN RAISE data_exception; END IF;
      a:=coalesce(canvas_private.binding_attr(el,'data-in'),'0')::int;b:=coalesce(canvas_private.binding_attr(el,'data-out'),d::text)::int;
      o:=coalesce(canvas_private.binding_attr(el,'data-media-offset-ms'),'0')::int;
      IF a<0 OR b>d OR a>=b OR o NOT BETWEEN 0 AND 86400000 THEN RAISE data_exception; END IF;
      items:=items||jsonb_build_object('id',lower(v),'layer',layer,'kind',kind,'a',a,'b',b,'o',o);n:=n+1;
    END LOOP;
  END LOOP;
  IF n<>cardinality(xpath('//@data-asset-id|//@data-font-asset-id',tree)) THEN RAISE data_exception; END IF;
  RETURN items;
EXCEPTION WHEN data_exception OR syntax_error_or_access_rule_violation THEN RAISE EXCEPTION USING ERRCODE='CV001',MESSAGE='asset_unavailable';
END; $$;

CREATE OR REPLACE FUNCTION canvas_private.commit_pins(p_site_id uuid,p_canvas_id uuid,p_version integer,p_source_html text,
  p_base_canvas_id uuid,p_base_version integer,p_copy boolean) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE manifest jsonb; m jsonb; asset uuid;src canvas_private.verified_sources;prev canvas_private.canvas_revision_assets;j uuid;f boolean;active_profile jsonb;kind text;
BEGIN
  IF p_copy THEN
    INSERT INTO canvas_private.canvas_revision_assets SELECT p_site_id,p_canvas_id,p_version,asset_id,digest,object_id,object_version FROM canvas_private.canvas_revision_assets
      WHERE (site_id,canvas_id,version)=(p_site_id,p_base_canvas_id,p_base_version);
    INSERT INTO canvas_private.media_layers SELECT p_canvas_id,p_version,layer_id,asset_id,job_id,clip_in,clip_out,media_offset FROM canvas_private.media_layers
      WHERE (canvas_id,version)=(p_base_canvas_id,p_base_version);
    RETURN;
  END IF;
  manifest:=canvas_private.binding_manifest(p_source_html);
  IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(manifest) x)>100 THEN RAISE EXCEPTION USING ERRCODE='CV002',MESSAGE='quota_exceeded'; END IF;
  SELECT media_enabled INTO f FROM public.canvas_site_features WHERE site_id=p_site_id;
  active_profile:=canvas_private.processing_profile(p_site_id);
  FOR m IN SELECT * FROM jsonb_array_elements(manifest) LOOP
    asset:=(m->>'id')::uuid;kind:=m->>'kind';
    SELECT * INTO prev FROM canvas_private.canvas_revision_assets WHERE (canvas_id,version,asset_id)=(p_base_canvas_id,p_base_version,asset);
    SELECT * INTO src FROM canvas_private.checked_source(p_site_id,asset);
    IF NOT FOUND OR (prev.asset_id IS NOT NULL AND (src.digest,src.object_id,src.object_version) IS DISTINCT FROM (prev.digest,prev.object_id,prev.object_version)) OR NOT(CASE kind WHEN 'font' THEN src.mime IN ('font/woff','font/woff2')
      WHEN 'svg' THEN src.mime='image/svg+xml' WHEN 'image' THEN src.mime IN ('image/jpeg','image/gif','image/png','image/webp')
      WHEN 'video' THEN starts_with(src.mime,'video/') WHEN 'audio' THEN starts_with(src.mime,'audio/') ELSE true END) THEN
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
REVOKE ALL ON FUNCTION canvas_private.binding_attr(xml,text),canvas_private.binding_manifest(text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;