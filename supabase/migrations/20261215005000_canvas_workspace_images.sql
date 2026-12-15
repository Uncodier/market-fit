BEGIN;
SET LOCAL lock_timeout = '5s';

-- The digest in an object key is an expectation, not a byte attestation. The
-- caller must verify the bytes and recheck visibility/generation before use.
CREATE FUNCTION public.canvas_workspace_images(p_site_id uuid, p_asset_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.is_request_actor(auth.uid()) OR p_site_id IS NULL OR
     cardinality(p_asset_ids) IS NULL OR cardinality(p_asset_ids) NOT BETWEEN 1 AND 24 THEN
    RETURN '[]'::jsonb;
  END IF;
  -- visible_source owns the exact-key lookup and runs under asset AND Storage
  -- RLS as the non-bypass reader. Do not prepare a proof or expose a locator.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'digest', s.digest,
    'mime', s.mime, 'bytes', s.bytes, 'object_id', s.object_id, 'object_version', s.object_version)
    ORDER BY a.id), '[]'::jsonb) INTO result
  FROM (SELECT DISTINCT unnest(p_asset_ids) AS id) a
  CROSS JOIN LATERAL canvas_private.visible_source(p_site_id, a.id) s
  WHERE s.bytes BETWEEN 1 AND 8388608 AND s.mime IN ('image/png', 'image/jpeg', 'image/webp')
    AND s.object_key = p_site_id::text || '/' || a.id::text || '/' || s.digest ||
      CASE s.mime WHEN 'image/png' THEN '.png' WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/webp' THEN '.webp' END;
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.canvas_workspace_images(uuid,uuid[]) FROM PUBLIC, anon, authenticated, service_role, canvas_source_attester, canvas_media_worker;
GRANT EXECUTE ON FUNCTION public.canvas_workspace_images(uuid,uuid[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;