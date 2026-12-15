BEGIN;
SET LOCAL lock_timeout = '5s';

-- The object name alone is not proof that Storage finished the admitted file.
-- Inspect backend object metadata, never uploader-supplied user_metadata. A
-- pre-upload permission probe may lack size/MIME; a readable object may not.
CREATE FUNCTION canvas_private.source_object_matches(p_name text,p_meta jsonb,p_probe boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE parts text[] := string_to_array(p_name,'/'); tenant uuid; asset uuid; ext text;
BEGIN
  IF coalesce(array_length(parts,1),0)<>3 OR parts[3] !~ '^[a-f0-9]{64}\.[a-z0-9]{1,8}$' THEN RETURN false; END IF;
  BEGIN tenant:=parts[1]::uuid; asset:=parts[2]::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN false; END;
  IF parts[1]<>tenant::text OR parts[2]<>asset::text OR p_probe IS NULL OR
     (p_meta IS NOT NULL AND jsonb_typeof(p_meta)<>'object') THEN RETURN false; END IF;
  ext:=split_part(parts[3],'.',2);
  RETURN canvas_private.source_access(tenant,CASE WHEN p_probe THEN 'insert' ELSE 'select' END) AND EXISTS (
    SELECT FROM public.assets a WHERE (a.site_id,a.id)=(tenant,asset) AND a.is_public IS FALSE
      AND a.file_path='canvas-sources/'||p_name AND (NOT p_probe OR a.user_id=auth.uid())
      AND a.file_size BETWEEN 1 AND 104857600 AND (ext,a.file_type) IN (
        ('png','image/png'),('jpg','image/jpeg'),('webp','image/webp'),('gif','image/gif'),('svg','image/svg+xml'),
        ('wav','audio/wav'),('mp3','audio/mpeg'),('m4a','audio/mp4'),('ogg','audio/ogg'),('webm','audio/webm'),
        ('mp4','video/mp4'),('webm','video/webm'),('woff','font/woff'),('woff2','font/woff2'),
        ('pdf','application/pdf'),('bin','application/octet-stream'))
      AND ((p_probe AND NOT coalesce(p_meta ? 'size',false)) OR p_meta->>'size'=a.file_size::text)
      AND ((p_probe AND NOT coalesce(p_meta ? 'mimetype',false)) OR p_meta->>'mimetype'=a.file_type));
END; $$;
REVOKE ALL ON FUNCTION canvas_private.source_object_matches(text,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION canvas_private.source_object_matches(text,jsonb,boolean) TO authenticated;
ALTER POLICY canvas_source_read_guard ON storage.objects USING
  (bucket_id<>'canvas-sources' OR canvas_private.source_object_matches(name,metadata,false));
ALTER POLICY canvas_source_insert_guard ON storage.objects WITH CHECK
  (bucket_id<>'canvas-sources' OR canvas_private.source_object_matches(name,metadata,true));

-- A private asset row must name its OWN completed object. Even a caller with
-- access to two assets must not accidentally bind one identity to the other.
CREATE OR REPLACE FUNCTION public.canvas_source_library(p_site_id uuid,p_query text DEFAULT '',p_after uuid DEFAULT NULL,p_limit int DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.source_access(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_query IS NULL OR length(p_query)>200 THEN RETURN canvas_private.failure('invalid_input'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT a.id,a.name,a.file_type,a.file_size FROM public.assets a WHERE a.site_id=p_site_id AND (p_after IS NULL OR a.id>p_after)
      AND (p_query='' OR strpos(lower(a.name),lower(p_query))>0)
      AND (a.file_path NOT LIKE 'canvas-sources/%' OR (a.is_public IS FALSE AND EXISTS (SELECT FROM storage.objects o
        WHERE o.bucket_id='canvas-sources' AND o.name=substring(a.file_path FROM 16)
          AND starts_with(o.name,a.site_id::text||'/'||a.id::text||'/')))) ORDER BY a.id LIMIT p_limit+1),
    page AS (SELECT * FROM candidates ORDER BY id LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM page p),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT id FROM page ORDER BY id DESC LIMIT 1) END,
    'can_upload',canvas_private.source_access(p_site_id,'insert')) INTO result;
  RETURN result;
END; $$;
COMMIT;
