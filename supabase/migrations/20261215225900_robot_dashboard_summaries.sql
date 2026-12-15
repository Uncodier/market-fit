BEGIN;

-- These are independently optional reads. In particular a tab avatar is an
-- indexed top-1 image lookup, never an exact asset count or a history scan.
CREATE OR REPLACE FUNCTION public.get_robot_dashboard_summaries(
  p_site_id uuid, p_instance_ids uuid[],
  p_include_avatar boolean DEFAULT false, p_include_nodes boolean DEFAULT false,
  p_include_counts boolean DEFAULT false, p_include_recent_assets boolean DEFAULT false,
  p_include_messages boolean DEFAULT false
)
RETURNS TABLE (
  instance_id uuid, avatar_path text, node_count bigint, workflow_count bigint,
  asset_count bigint, requirement_count bigint, recent_assets jsonb,
  user_message jsonb, agent_message jsonb
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $function$
DECLARE
  visible_ids uuid[];
  avatars jsonb;
  nodes jsonb;
  assets_total jsonb;
  requirements_total jsonb;
  recents jsonb;
  messages jsonb;
BEGIN
  IF p_site_id IS NULL OR p_instance_ids IS NULL OR cardinality(p_instance_ids) > 50 THEN
    RAISE EXCEPTION 'A site and at most 50 instance IDs are required' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_instance_ids) = 0 THEN RETURN; END IF;

  -- Scope once through the caller's *parent* RLS. Never trust the supplied ids
  -- (even if the caller has access to both sites). Each branch still applies
  -- the child's own RLS and checks the child's site against this parent site.
  SELECT array_agg(i.id) INTO visible_ids FROM public.remote_instances i
  WHERE i.site_id = p_site_id AND i.id = ANY(p_instance_ids);
  IF visible_ids IS NULL THEN RETURN; END IF;

  IF p_include_avatar THEN
    SELECT jsonb_object_agg(v.id, a.file_path) INTO avatars
    FROM unnest(visible_ids) v(id)
    CROSS JOIN LATERAL (
      SELECT a.file_path FROM public.assets a
      WHERE a.site_id = p_site_id AND a.instance_id = v.id AND a.file_type LIKE 'image/%'
      ORDER BY a.created_at DESC, a.id DESC LIMIT 1
    ) a;
  END IF;

  -- Unlike the bounded previews, counts are exact across *all* visible rows,
  -- grouped once per requested table. No PostgREST result-page limit applies.
  IF p_include_nodes THEN
    SELECT jsonb_object_agg(g.instance_id, jsonb_build_array(g.total - g.workflows, g.workflows)) INTO nodes
    FROM (
      SELECT n.instance_id, count(*) AS total,
        count(*) FILTER (WHERE n.type IN ('wf-trigger', 'wf-step', 'wf-condition')) AS workflows
      FROM public.instance_nodes n
      WHERE n.site_id = p_site_id AND n.instance_id = ANY(visible_ids)
      GROUP BY n.instance_id
    ) g;
  END IF;

  IF p_include_counts THEN
    SELECT jsonb_object_agg(g.instance_id, g.total) INTO assets_total FROM (
      SELECT a.instance_id, count(*) AS total FROM public.assets a
      WHERE a.site_id = p_site_id AND a.instance_id = ANY(visible_ids)
      GROUP BY a.instance_id
    ) g;
    SELECT jsonb_object_agg(g.instance_id, g.total) INTO requirements_total FROM (
      SELECT r.instance_id, count(*) AS total FROM public.requirement_status r
      WHERE r.site_id = p_site_id AND r.instance_id = ANY(visible_ids)
      GROUP BY r.instance_id
    ) g;
  END IF;

  IF p_include_recent_assets THEN
    SELECT jsonb_object_agg(v.id, recent.rows) INTO recents
    FROM unnest(visible_ids) v(id)
    CROSS JOIN LATERAL (
      SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC, r.id DESC), '[]'::jsonb) AS rows
      FROM (
        SELECT a.id, a.file_path, a.name, a.file_type, a.created_at FROM public.assets a
        WHERE a.site_id = p_site_id AND a.instance_id = v.id
        ORDER BY a.created_at DESC, a.id DESC LIMIT 3
      ) r
    ) recent;
  END IF;

  IF p_include_messages THEN
    -- Three indexed top-1 reads per instance (one for each exact log type).
    -- For the agent preview choose the newer of the system/agent candidates.
    WITH latest AS MATERIALIZED (
      SELECT DISTINCT ON (v.id, k.author) v.id AS robot_id, k.author,
        l.message, l.created_at, l.details -> 'attachments' AS attachments
      FROM unnest(visible_ids) v(id)
      CROSS JOIN (VALUES ('user_action', 'user'), ('agent_action', 'agent'), ('system', 'agent')) k(kind, author)
      CROSS JOIN LATERAL (
        SELECT l.id, l.created_at, l.message, l.details FROM public.instance_logs l
        WHERE l.site_id = p_site_id AND l.instance_id = v.id AND l.log_type = k.kind
        ORDER BY l.created_at DESC, l.id DESC LIMIT 1
      ) l
      ORDER BY v.id, k.author, l.created_at DESC, l.id DESC
    ), previews AS (
      SELECT l.robot_id, l.author, jsonb_build_object(
        'message', l.message, 'created_at', l.created_at, 'attachment_count', a.n,
        -- Do not serialize arbitrary JSON (signed URLs, metadata or nested
        -- objects) as a filename. The modal displays a name only for one file.
        'attachment_name', CASE WHEN a.n = 1 THEN coalesce(
          CASE WHEN jsonb_typeof(a.first_file -> 'name') = 'string' THEN nullif(a.first_file ->> 'name', '') END,
          CASE WHEN jsonb_typeof(a.first_file -> 'file_name') = 'string' THEN nullif(a.first_file ->> 'file_name', '') END,
          CASE WHEN jsonb_typeof(a.first_file -> 'title') = 'string' THEN nullif(a.first_file ->> 'title', '') END
        ) END
      ) AS preview
      FROM latest l CROSS JOIN LATERAL (
        SELECT CASE WHEN jsonb_typeof(l.attachments) = 'array' THEN jsonb_array_length(l.attachments) ELSE 0 END AS n,
          l.attachments -> 0 AS first_file
      ) a
    )
    SELECT jsonb_object_agg(g.robot_id, g.authors) INTO messages FROM (
      SELECT p.robot_id, jsonb_object_agg(p.author, p.preview) AS authors FROM previews p GROUP BY p.robot_id
    ) g;
  END IF;

  RETURN QUERY
  SELECT v.id, avatars ->> v.id::text,
    CASE WHEN p_include_nodes THEN coalesce((nodes -> v.id::text ->> 0)::bigint, 0) END,
    CASE WHEN p_include_nodes THEN coalesce((nodes -> v.id::text ->> 1)::bigint, 0) END,
    CASE WHEN p_include_counts THEN coalesce((assets_total ->> v.id::text)::bigint, 0) END,
    CASE WHEN p_include_counts THEN coalesce((requirements_total ->> v.id::text)::bigint, 0) END,
    recents -> v.id::text, messages -> v.id::text -> 'user', messages -> v.id::text -> 'agent'
  FROM unnest(visible_ids) v(id);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_robot_dashboard_summaries(uuid,uuid[],boolean,boolean,boolean,boolean,boolean)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_robot_dashboard_summaries(uuid,uuid[],boolean,boolean,boolean,boolean,boolean)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;