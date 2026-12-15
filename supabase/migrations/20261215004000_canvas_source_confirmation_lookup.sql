BEGIN;
SET LOCAL lock_timeout = '5s';

-- Source policies need the actor's workspace scope, not the navigation projection
-- that also computes Canvas and assistant features on every Storage row check.
CREATE OR REPLACE FUNCTION canvas_private.source_access(p_site uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT canvas_private.site_can(p_site,p_action) AND EXISTS (
    SELECT FROM public.workspace_screen_scope_before_canvas(p_site) AS s
    WHERE s->>'actor_id'=auth.uid()::text AND s->>'site_id'=p_site::text AND s->>'location_restricted'='false'
      AND (s->>'role' IN ('admin','owner') OR NOT (s->'blocked_screens' ? 'assets')));
$$;

-- Keep the existing non-bypass owner, ACL, and row policies. Derive the exact
-- indexed Storage name from the visible asset rather than prefixing every object
-- name in the bucket. Use the same bytewise collation as the live-object index.
CREATE OR REPLACE FUNCTION canvas_private.visible_source(p_site uuid,p_asset uuid) RETURNS TABLE
  (object_key text, object_id uuid, object_version text, digest text, mime text, bytes integer, author uuid, upload_allowed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET row_security=on AS $$
DECLARE a record;
BEGIN
  SELECT file_type,file_size,user_id,substr(file_path,length('canvas-sources/')+1) AS storage_name INTO a
    FROM public.assets WHERE (site_id,id)=(p_site,p_asset) AND is_public IS FALSE
      AND starts_with(file_path,'canvas-sources/') AND file_size BETWEEN 1 AND 104857600;
  IF NOT FOUND THEN RETURN; END IF;
  IF a.storage_name !~ ('^'||p_site::text||'/'||p_asset::text||'/[0-9a-f]{64}\.[a-z0-9]{1,8}$')
    OR canvas_private.source_access(p_site,'select') IS NOT TRUE THEN RETURN; END IF;

  RETURN QUERY SELECT o.name,o.id,o.version::text,split_part(split_part(o.name,'/',3),'.',1),
    a.file_type::text,a.file_size::int,a.user_id,a.user_id=auth.uid() AND canvas_private.source_access(p_site,'insert')
  FROM storage.objects o WHERE o.bucket_id='canvas-sources' AND o.name COLLATE "C" = a.storage_name
    AND o.owner_id=a.user_id::text AND o.archived_at IS NULL AND o.is_delete_marker IS FALSE
    AND length(o.version::text) BETWEEN 1 AND 200
    AND o.metadata->>'size'=a.file_size::text AND o.metadata->>'mimetype'=a.file_type;
END;
$$;

COMMIT;