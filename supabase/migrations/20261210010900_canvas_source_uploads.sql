BEGIN;
SET LOCAL lock_timeout = '5s';

-- A Canvas upload is never placed in the legacy public Assets bucket.
INSERT INTO storage.buckets(id,name,public,file_size_limit)
VALUES ('canvas-sources','canvas-sources',false,104857600);

CREATE FUNCTION canvas_private.source_access(p_site uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT canvas_private.site_can(p_site,p_action) AND EXISTS (SELECT FROM public.read_workspace_screen_scope(p_site) AS s
    WHERE s->>'actor_id'=auth.uid()::text AND s->>'location_restricted'='false' AND
      (s->>'role' IN ('admin','owner') OR NOT (s->'blocked_screens' ? 'assets')));
$$;
CREATE FUNCTION canvas_private.can_use_source(p_name text,p_insert boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE parts text[] := string_to_array(p_name,'/'); tenant uuid; asset uuid;
BEGIN
  IF coalesce(array_length(parts,1),0)<>3 OR parts[3] !~ '^[a-f0-9]{64}\.[a-z0-9]{1,8}$' THEN RETURN false; END IF;
  BEGIN tenant:=parts[1]::uuid; asset:=parts[2]::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN false; END;
  RETURN canvas_private.source_access(tenant,CASE WHEN p_insert THEN 'insert' ELSE 'select' END) AND EXISTS (
    SELECT FROM public.assets a WHERE (a.site_id,a.id)=(tenant,asset) AND a.is_public IS FALSE
      AND a.file_path='canvas-sources/'||p_name AND (NOT p_insert OR a.user_id=auth.uid()));
END; $$;
REVOKE ALL ON FUNCTION canvas_private.source_access(uuid,text),canvas_private.can_use_source(text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION canvas_private.source_access(uuid,text),canvas_private.can_use_source(text,boolean) TO authenticated;

CREATE POLICY canvas_source_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id<>'canvas-sources') WITH CHECK (bucket_id<>'canvas-sources');
CREATE POLICY canvas_source_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id<>'canvas-sources' OR canvas_private.can_use_source(name,false));
CREATE POLICY canvas_source_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id<>'canvas-sources' OR canvas_private.can_use_source(name,true));
CREATE POLICY canvas_source_immutable ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id<>'canvas-sources') WITH CHECK (bucket_id<>'canvas-sources');
CREATE POLICY canvas_source_preserve ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING (bucket_id<>'canvas-sources');
CREATE POLICY canvas_source_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='canvas-sources' AND canvas_private.can_use_source(name,false));
CREATE POLICY canvas_source_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='canvas-sources' AND canvas_private.can_use_source(name,true));

CREATE FUNCTION public.canvas_admit_source(p_site_id uuid,p_asset_id uuid,p_name text,p_digest text,p_ext text,p_mime text,p_size int)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $$
DECLARE target text; existing public.assets%ROWTYPE;
BEGIN
  IF NOT canvas_private.source_access(p_site_id,'insert') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_asset_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 200 OR p_name~'[[:cntrl:]]'
    OR p_digest IS NULL OR p_digest!~'^[0-9a-f]{64}$' OR p_ext IS NULL OR p_ext!~'^[a-z0-9]{1,8}$'
    OR p_mime IS NULL OR p_mime!~'^[a-z]+/[a-z0-9.+-]{1,60}$' OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 104857600
    THEN RETURN canvas_private.failure('invalid_input'); END IF;
  target:='canvas-sources/'||p_site_id::text||'/'||p_asset_id::text||'/'||p_digest||'.'||p_ext;
  INSERT INTO public.assets(id,site_id,user_id,name,is_public,file_path,file_type,file_size)
    VALUES (p_asset_id,p_site_id,auth.uid(),btrim(p_name),false,target,p_mime,p_size) ON CONFLICT (id) DO NOTHING;
  SELECT * INTO existing FROM public.assets WHERE id=p_asset_id AND site_id=p_site_id AND user_id=auth.uid();
  IF NOT FOUND OR existing.file_path IS DISTINCT FROM target OR existing.file_size IS DISTINCT FROM p_size
    OR existing.file_type IS DISTINCT FROM p_mime OR existing.name IS DISTINCT FROM btrim(p_name) OR existing.is_public IS DISTINCT FROM false
    THEN RETURN canvas_private.failure('asset_unavailable'); END IF;
  RETURN jsonb_build_object('id',p_asset_id,'name',existing.name,'mime',p_mime);
END; $$;
REVOKE ALL ON FUNCTION public.canvas_admit_source(uuid,uuid,text,text,text,text,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.canvas_admit_source(uuid,uuid,text,text,text,text,int) TO authenticated;

-- Only sanitized metadata leaves this function. A staged asset whose upload
-- has not arrived is not yet available in the media bin.
CREATE FUNCTION public.canvas_source_library(p_site_id uuid,p_query text DEFAULT '',p_after uuid DEFAULT NULL,p_limit int DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.source_access(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_query IS NULL OR length(p_query)>200 THEN RETURN canvas_private.failure('invalid_input'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT a.id,a.name,a.file_type,a.file_size FROM public.assets a WHERE a.site_id=p_site_id AND (p_after IS NULL OR a.id>p_after)
      AND (p_query='' OR strpos(lower(a.name),lower(p_query))>0)
      AND (a.file_path NOT LIKE 'canvas-sources/%' OR EXISTS (SELECT FROM storage.objects o
        WHERE o.bucket_id='canvas-sources' AND o.name=substring(a.file_path FROM 16))) ORDER BY a.id LIMIT p_limit+1),
    page AS (SELECT * FROM candidates ORDER BY id LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM page p),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT id FROM page ORDER BY id DESC LIMIT 1) END,
    'can_upload',canvas_private.source_access(p_site_id,'insert')) INTO result;
  RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.canvas_source_library(uuid,text,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.canvas_source_library(uuid,text,uuid,int) TO authenticated;
COMMIT;