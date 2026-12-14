BEGIN;

CREATE FUNCTION canvas_private.failure(p_code text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT jsonb_build_object('error',jsonb_build_object('code',p_code)); $$;

-- Reads are invoker RPCs: pagination happens on authorized rows, and a
-- future restrictive RLS policy also applies before the body can be returned.
CREATE FUNCTION public.canvas_collection(p_site_id uuid,p_query text DEFAULT '',p_status text DEFAULT 'active',
  p_before_updated_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.site_can(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_query IS NULL OR length(p_query)>200 OR p_status IS NULL OR p_status NOT IN ('active','archived')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before_updated_at IS NULL)<>(p_before_id IS NULL)
    OR NOT isfinite(p_before_updated_at) THEN RETURN canvas_private.failure('invalid_input'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT c.id,c.title,c.head_version,c.width,c.height,c.duration_ms,c.updated_at,c.archived_at
      FROM public.canvases c WHERE c.site_id=p_site_id AND (c.archived_at IS NULL)=(p_status='active')
        AND (p_before_id IS NULL OR (c.updated_at,c.id)<(p_before_updated_at,p_before_id))
        AND (p_query='' OR strpos(lower(c.title),lower(p_query))>0)
      ORDER BY c.updated_at DESC,c.id DESC LIMIT p_limit+1
  ), page AS (SELECT * FROM candidates ORDER BY updated_at DESC,id DESC LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg((to_jsonb(p)-'id') || jsonb_build_object('canvas_id',p.id)
    ORDER BY p.updated_at DESC,p.id DESC) FROM page p),'[]'::jsonb),
    'next_cursor',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN
      (SELECT jsonb_build_object('updated_at',updated_at,'id',id) FROM page ORDER BY updated_at,id LIMIT 1) END,
    'permissions',jsonb_build_object('insert',canvas_private.site_can(p_site_id,'insert'),
      'update',canvas_private.site_can(p_site_id,'update'),'delete',canvas_private.site_can(p_site_id,'delete'))) INTO result;
  RETURN result;
END; $$;

CREATE FUNCTION public.canvas_snapshot(p_site_id uuid,p_canvas_id uuid,p_version integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.site_can(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_canvas_id IS NULL OR p_version<=0 THEN RETURN canvas_private.failure('invalid_input'); END IF;
  SELECT jsonb_build_object('canvas_id',c.id,'head_version',c.head_version,'version',v.version,'title',v.title,
    'archived_at',c.archived_at,'html',v.source_html,'bytes',v.bytes,'sha256',v.sha256,'runtime_version',v.runtime_version,
    'width',v.width,'height',v.height,'duration_ms',v.duration_ms,'permissions',jsonb_build_object(
      'update',c.archived_at IS NULL AND canvas_private.site_can(p_site_id,'update'),
      'insert',canvas_private.site_can(p_site_id,'insert'),'delete',canvas_private.site_can(p_site_id,'delete')))
    INTO result FROM public.canvases c JOIN public.canvas_versions v ON (v.site_id,v.canvas_id)=(c.site_id,c.id)
    AND v.version=coalesce(p_version,c.head_version) WHERE (c.site_id,c.id)=(p_site_id,p_canvas_id);
  RETURN coalesce(result,canvas_private.failure('not_found'));
END; $$;

CREATE FUNCTION public.canvas_history(p_site_id uuid,p_canvas_id uuid,p_before_version integer DEFAULT NULL,p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT canvas_private.site_can(p_site_id,'select') THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_canvas_id IS NULL OR p_before_version<=0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RETURN canvas_private.failure('invalid_input'); END IF;
  IF NOT EXISTS (SELECT c.id FROM public.canvases c WHERE (c.site_id,c.id)=(p_site_id,p_canvas_id)) THEN
    RETURN canvas_private.failure('not_found'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT v.version,v.title,v.created_at,v.created_by_user_id AS author_id,v.producer,v.change_kind,v.summary,v.sha256,v.bytes
      FROM public.canvas_versions v WHERE (v.site_id,v.canvas_id)=(p_site_id,p_canvas_id)
        AND (p_before_version IS NULL OR v.version<p_before_version) ORDER BY v.version DESC LIMIT p_limit+1
  ), page AS (SELECT * FROM candidates ORDER BY version DESC LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.version DESC) FROM page p),'[]'::jsonb),
    'next_cursor',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT min(version) FROM page) END) INTO result;
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.canvas_collection(uuid,text,text,timestamptz,uuid,integer),public.canvas_snapshot(uuid,uuid,integer),
  public.canvas_history(uuid,uuid,integer,integer),canvas_private.failure(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.canvas_collection(uuid,text,text,timestamptz,uuid,integer),public.canvas_snapshot(uuid,uuid,integer),
  public.canvas_history(uuid,uuid,integer,integer),canvas_private.failure(text),canvas_private.site_can(uuid,text) TO authenticated;
COMMIT;