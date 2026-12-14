BEGIN;
SET LOCAL lock_timeout = '5s';

-- Playback metadata, not attestation. The digest in a key is only an expected
-- digest: the web reader must hash the private bytes before releasing them.
CREATE FUNCTION public.canvas_workspace_videos(p_site_id uuid, p_asset_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.is_request_actor(auth.uid()) OR p_site_id IS NULL OR
     cardinality(p_asset_ids) IS NULL OR cardinality(p_asset_ids) NOT BETWEEN 1 AND 24 THEN
    RETURN '[]'::jsonb;
  END IF;
  -- visible_source runs as the existing non-bypass reader under asset AND
  -- Storage RLS. It checks site/screen access, both owners and the live object.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'digest', s.digest,
    'mime', s.mime, 'bytes', s.bytes, 'object_id', s.object_id, 'object_version', s.object_version)
    ORDER BY a.id), '[]'::jsonb) INTO result
  FROM (SELECT DISTINCT unnest(p_asset_ids) AS id) a
  CROSS JOIN LATERAL canvas_private.visible_source(p_site_id, a.id) s
  WHERE s.bytes BETWEEN 1 AND 16777216 AND s.mime IN ('video/mp4', 'video/webm')
    AND s.object_key = p_site_id::text || '/' || a.id::text || '/' || s.digest ||
      CASE s.mime WHEN 'video/mp4' THEN '.mp4' ELSE '.webm' END;
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.canvas_workspace_videos(uuid,uuid[]) FROM PUBLIC, anon, authenticated, service_role, canvas_source_attester, canvas_media_worker;
GRANT EXECUTE ON FUNCTION public.canvas_workspace_videos(uuid,uuid[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;