BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The verified-only index/library remains in use by the existing upload contract.
CREATE INDEX canvas_asset_catalog_page ON public.assets(site_id, id);

CREATE FUNCTION public.canvas_asset_catalog(p_site_id uuid, p_query text DEFAULT '', p_after uuid DEFAULT NULL, p_limit int DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF canvas_private.source_access(p_site_id, 'select') IS NOT TRUE THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 24 OR p_query IS NULL OR length(p_query) > 200 THEN
    RETURN canvas_private.failure('invalid_input');
  END IF;
  -- Apply the actor's real asset RLS, site, literal name filter and cursor before LIMIT.
  -- Check readiness only for private source candidates on the emitted page, not the whole library.
  WITH candidates AS MATERIALIZED (
    SELECT a.id, left(coalesce(nullif(a.name, ''), 'Untitled asset'), 200) AS name,
      left(coalesce(nullif(a.file_type, ''), 'application/octet-stream'), 128) AS file_type,
      a.file_size, a.is_public IS TRUE AS public_media,
      a.is_public IS FALSE AND starts_with(a.file_path, 'canvas-sources/') AS private_source
    FROM public.assets a
    WHERE a.site_id = p_site_id AND (p_after IS NULL OR a.id > p_after)
      AND (p_query = '' OR strpos(lower(a.name), lower(p_query)) > 0)
    ORDER BY a.id LIMIT p_limit + 1
  ), page AS MATERIALIZED (SELECT * FROM candidates ORDER BY id LIMIT p_limit)
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'file_type', file_type,
      'file_size', file_size, 'public_media', public_media, 'insertable',
      CASE WHEN private_source THEN canvas_private.source_ready(p_site_id, id) ELSE false END) ORDER BY id) FROM page), '[]'::jsonb),
    'next', CASE WHEN (SELECT count(*) FROM candidates) > p_limit THEN (SELECT id FROM page ORDER BY id DESC LIMIT 1) END,
    'can_upload', canvas_private.source_access(p_site_id, 'insert') IS TRUE
  ) INTO result;
  RETURN result;
END; $$;

-- No prepare/attest/write and no key supplied by the caller. checked_source intersects
-- the private attestation with visible_source's non-BYPASSRLS asset *and* Storage read,
-- including source_access, the live generation and both owners. Return no arbitrary path.
CREATE FUNCTION public.canvas_library_thumbnail_source(p_site_id uuid, p_asset_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('digest', s.digest, 'bytes', s.bytes, 'mime', s.mime,
    'object_id', s.object_id, 'object_version', s.object_version)
  FROM canvas_private.checked_source(p_site_id, p_asset_id) s
  WHERE canvas_private.is_request_actor(auth.uid()) AND s.bytes BETWEEN 1 AND 8388608
    AND s.mime IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif');
$$;

REVOKE ALL ON FUNCTION public.canvas_asset_catalog(uuid,text,uuid,int), public.canvas_library_thumbnail_source(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, canvas_media_worker, canvas_source_attester;
GRANT EXECUTE ON FUNCTION public.canvas_asset_catalog(uuid,text,uuid,int), public.canvas_library_thumbnail_source(uuid,uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;