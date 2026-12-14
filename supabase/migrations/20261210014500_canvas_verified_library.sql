BEGIN;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION canvas_private.source_ready(p_site uuid,p_asset uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT FROM canvas_private.checked_source(p_site,p_asset)); $$;
REVOKE ALL ON FUNCTION canvas_private.source_ready(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION canvas_private.source_ready(uuid,uuid) TO authenticated;
CREATE INDEX canvas_verified_lookup ON public.assets(site_id,id) WHERE is_public IS FALSE AND file_path LIKE 'canvas-sources/%';
-- Filter before pagination, not after. A mutable legacy path, unfinished
-- object or direct upload without a server byte attestation cannot be picked.
CREATE OR REPLACE FUNCTION public.canvas_source_library(p_site_id uuid,p_query text DEFAULT '',p_after uuid DEFAULT NULL,p_limit int DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.source_access(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_query IS NULL OR length(p_query)>200 THEN RETURN canvas_private.failure('invalid_input'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT a.id,a.name,a.file_type,a.file_size FROM public.assets a WHERE a.site_id=p_site_id AND (p_after IS NULL OR a.id>p_after)
      AND a.is_public IS FALSE AND a.file_path LIKE 'canvas-sources/%' AND (p_query='' OR strpos(lower(a.name),lower(p_query))>0)
      AND canvas_private.source_ready(p_site_id,a.id) ORDER BY a.id LIMIT p_limit+1),page AS (SELECT * FROM candidates ORDER BY id LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM page p),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT id FROM page ORDER BY id DESC LIMIT 1) END,
    'can_upload',canvas_private.source_access(p_site_id,'insert')) INTO result;
  RETURN result;
END; $$;
COMMIT;