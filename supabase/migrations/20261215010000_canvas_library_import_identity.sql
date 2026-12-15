BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- NULL means standalone. Nothing can identify previous imports reliably.
ALTER TABLE public.assets ADD COLUMN canvas_import_source_id uuid;
COMMENT ON COLUMN public.assets.canvas_import_source_id IS
  'Original public asset of this actor-scoped private Canvas import; not a read grant or byte attestation.';
CREATE UNIQUE INDEX canvas_library_import_identity ON public.assets(site_id, user_id, canvas_import_source_id)
  WHERE canvas_import_source_id IS NOT NULL;
-- Support FK cleanup for ALL actors, without a scan on each asset deletion.
CREATE INDEX canvas_library_import_original ON public.assets(canvas_import_source_id) WHERE canvas_import_source_id IS NOT NULL;

-- Keep a single catalog paging index; the PK already makes each (site,id) unique.
-- A mapped original cannot move across sites. Deleting it detaches only the
-- link, never the private asset, its bytes, or a revision's identity.
DROP INDEX public.canvas_asset_catalog_page;
CREATE UNIQUE INDEX canvas_asset_catalog_page ON public.assets(site_id, id);
ALTER TABLE public.assets ADD CONSTRAINT canvas_library_import_same_site
  FOREIGN KEY (site_id, canvas_import_source_id) REFERENCES public.assets(site_id, id)
  ON DELETE SET NULL (canvas_import_source_id);

CREATE FUNCTION canvas_private.library_import_ext(mime text, bytes bigint) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN bytes BETWEEN 1 AND 8388608 AND mime IN ('image/png','image/jpeg','image/webp') THEN
    CASE mime WHEN 'image/jpeg' THEN 'jpg' ELSE split_part(mime,'/',2) END
    WHEN bytes BETWEEN 1 AND 16777216 AND mime IN ('video/mp4','video/webm') THEN split_part(mime,'/',2) END;
$$;
ALTER TABLE public.assets ADD CONSTRAINT canvas_library_import_private_shape CHECK (
  canvas_import_source_id IS NULL OR (id <> canvas_import_source_id AND site_id IS NOT NULL AND user_id IS NOT NULL
    AND is_public IS FALSE AND starts_with(file_path,'canvas-sources/' || site_id || '/' || id || '/') IS TRUE));

-- No definer read of an original. Legacy rows can store a media kind instead
-- of a MIME and can lack a byte count. URL allowlisting, fetching and byte
-- verification remain the application's job; this function grants none of them.
CREATE FUNCTION canvas_private.library_import_matches(p_site uuid, p_source uuid, p_name text, p_mime text, p_size bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT EXISTS (SELECT FROM public.assets s WHERE (s.site_id,s.id)=(p_site,p_source)
    AND s.is_public IS TRUE AND s.canvas_import_source_id IS NULL
    AND regexp_replace(s.name, '^[[:space:]]+|[[:space:]]+$', '', 'g') = p_name
    AND (s.file_size IS NULL OR s.file_size = p_size)
    AND lower(btrim(split_part(s.file_type,';',1))) IN (p_mime,split_part(p_mime,'/',1))
    AND lower(s.file_path) ~ CASE p_mime WHEN 'image/jpeg' THEN '\.jpe?g$' WHEN 'video/mp4' THEN '\.(mp4|m4v)$'
      ELSE '\.' || canvas_private.library_import_ext(p_mime,p_size) || '$' END);
$$;
REVOKE ALL ON FUNCTION canvas_private.library_import_ext(text,bigint),
  canvas_private.library_import_matches(uuid,uuid,text,text,bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION canvas_private.library_import_ext(text,bigint), canvas_private.library_import_matches(uuid,uuid,text,text,bigint),
  canvas_private.is_request_actor(uuid) TO authenticated;

-- Existing table INSERT/UPDATE grants also cover new columns. Enforce the
-- same scope on direct writes and never retag an existing standalone upload.
CREATE FUNCTION canvas_private.guard_library_import() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF TG_WHEN = 'AFTER' THEN
      -- Direct INSERT without RETURNING need not pass the table's SELECT policies.
      IF NOT EXISTS (SELECT FROM public.assets a WHERE a.id = NEW.id) THEN
        RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Canvas import unavailable';
      END IF;
      RETURN NEW;
    END IF;
    -- Do this before uniqueness and FK checks: an unreadable original and a
    -- missing one must not have distinguishable referential-integrity errors.
    IF canvas_private.is_request_actor(NEW.user_id) IS NOT TRUE
      OR canvas_private.source_access(NEW.site_id,'insert') IS NOT TRUE
      OR canvas_private.source_access(NEW.site_id,'select') IS NOT TRUE
      OR NEW.name IS NULL OR length(NEW.name) NOT BETWEEN 1 AND 200 OR NEW.name ~ '[[:cntrl:]]'
      OR NOT canvas_private.library_import_matches(NEW.site_id,NEW.canvas_import_source_id,NEW.name,NEW.file_type,NEW.file_size) THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Canvas import unavailable';
    END IF;
    IF (NEW.file_path ~ ('^canvas-sources/' || NEW.site_id || '/' || NEW.id || '/[0-9a-f]{64}\.' ||
         canvas_private.library_import_ext(NEW.file_type,NEW.file_size) || '$')) IS NOT TRUE THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Invalid Canvas import path or format';
    END IF;
  ELSE
    IF (OLD.id,OLD.site_id,OLD.user_id,OLD.is_public,OLD.file_path,OLD.file_type,OLD.file_size) IS DISTINCT FROM
       (NEW.id,NEW.site_id,NEW.user_id,NEW.is_public,NEW.file_path,NEW.file_type,NEW.file_size) THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Canvas import identity is immutable'; END IF;
    IF OLD.canvas_import_source_id IS NOT DISTINCT FROM NEW.canvas_import_source_id THEN RETURN NEW; END IF;
    -- Only nested owner-side referential cleanup may detach a copy. Do not
    -- infer deletion from an invoker's inability to SELECT the old original.
    IF NEW.canvas_import_source_id IS NULL AND pg_trigger_depth() > 1 AND
       current_user = (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = TG_RELID) THEN RETURN NEW; END IF;
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Canvas import identity is immutable';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.guard_library_import() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER canvas_library_import_insert BEFORE INSERT ON public.assets FOR EACH ROW
  WHEN (NEW.canvas_import_source_id IS NOT NULL) EXECUTE FUNCTION canvas_private.guard_library_import();
CREATE TRIGGER canvas_library_import_visible AFTER INSERT ON public.assets FOR EACH ROW
  WHEN (NEW.canvas_import_source_id IS NOT NULL) EXECUTE FUNCTION canvas_private.guard_library_import();
CREATE TRIGGER canvas_library_import_update BEFORE UPDATE ON public.assets FOR EACH ROW
  WHEN (OLD.canvas_import_source_id IS NOT NULL OR NEW.canvas_import_source_id IS NOT NULL) EXECUTE FUNCTION canvas_private.guard_library_import();

CREATE FUNCTION public.canvas_admit_library_import(p_site_id uuid, p_source_id uuid, p_asset_id uuid, p_name text,
  p_digest text, p_ext text, p_mime text, p_size integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); copy record; inserted uuid; id_collision boolean; violated text; relation_name text; schema_name text;
BEGIN
  IF canvas_private.is_request_actor(actor) IS NOT TRUE OR canvas_private.source_access(p_site_id,'select') IS NOT TRUE
    OR canvas_private.source_access(p_site_id,'insert') IS NOT TRUE THEN RETURN canvas_private.failure('forbidden'); END IF;
  IF p_source_id IS NULL OR p_asset_id IS NULL OR p_source_id = p_asset_id OR p_name IS NULL
    OR length(btrim(p_name)) NOT BETWEEN 1 AND 200 OR length(p_name)>200 OR p_name ~ '[[:cntrl:]]'
    OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_ext IS NULL
    OR p_ext IS DISTINCT FROM canvas_private.library_import_ext(p_mime,p_size) THEN RETURN canvas_private.failure('invalid_input'); END IF;
  IF NOT canvas_private.library_import_matches(p_site_id,p_source_id,btrim(p_name),p_mime,p_size) THEN
    RETURN canvas_private.failure('asset_unavailable'); END IF;
  BEGIN
    -- The BEFORE INSERT guard also runs on conflicting candidates. It checks
    -- the current original under RLS before either uniqueness check can act.
    INSERT INTO public.assets(id,site_id,user_id,name,is_public,file_path,file_type,file_size,canvas_import_source_id)
    VALUES (p_asset_id,p_site_id,actor,btrim(p_name),false,
      'canvas-sources/' || p_site_id || '/' || p_asset_id || '/' || p_digest || '.' || p_ext,p_mime,p_size,p_source_id)
    ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted;
    id_collision := NOT FOUND;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS violated = CONSTRAINT_NAME, relation_name = TABLE_NAME, schema_name = SCHEMA_NAME;
    IF (schema_name, relation_name, violated) IS DISTINCT FROM ('public','assets','canvas_library_import_identity') THEN RAISE; END IF;
    -- A concurrent/earlier request won the (site,actor,original) key with
    -- another candidate ID. Read its committed row in a fresh snapshot.
    id_collision := false;
  END;

  SELECT a.id,a.file_type INTO copy FROM public.assets a WHERE (a.site_id,a.user_id,a.canvas_import_source_id)=(p_site_id,actor,p_source_id)
    AND (NOT id_collision OR a.id=p_asset_id) AND a.is_public IS FALSE AND a.file_type=p_mime AND a.file_size=p_size
    AND a.file_path = 'canvas-sources/' || p_site_id || '/' || a.id || '/' || p_digest || '.' || p_ext;
  IF NOT FOUND OR NOT canvas_private.library_import_matches(p_site_id,p_source_id,btrim(p_name),p_mime,p_size) THEN
    -- A permission/visibility change during a wait must not commit a new claim.
    IF inserted IS NOT NULL THEN RAISE insufficient_privilege USING MESSAGE='Canvas import unavailable'; END IF;
    RETURN canvas_private.failure('asset_unavailable'); END IF;
  IF canvas_private.source_access(p_site_id,'insert') IS NOT TRUE OR canvas_private.source_access(p_site_id,'select') IS NOT TRUE THEN
    IF inserted IS NOT NULL THEN RAISE insufficient_privilege USING MESSAGE='Canvas import unavailable'; END IF;
    RETURN canvas_private.failure('forbidden'); END IF;
  -- The label belongs to the current original, not to the pinned bytes. Do
  -- not rewrite an old private label or infer new content after a source edit.
  RETURN jsonb_build_object('id',copy.id,'name',btrim(p_name),'mime',copy.file_type);
END; $$;
REVOKE ALL ON FUNCTION public.canvas_admit_library_import(uuid,uuid,uuid,text,text,text,text,integer)
  FROM PUBLIC, anon, authenticated, service_role, canvas_source_attester, canvas_media_worker;
GRANT EXECUTE ON FUNCTION public.canvas_admit_library_import(uuid,uuid,uuid,text,text,text,text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.canvas_asset_catalog(p_site_id uuid, p_query text DEFAULT '', p_after uuid DEFAULT NULL, p_limit int DEFAULT 24)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF canvas_private.is_request_actor(auth.uid()) IS NOT TRUE OR canvas_private.source_access(p_site_id, 'select') IS NOT TRUE THEN
    RETURN canvas_private.failure('forbidden'); END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 24 OR p_query IS NULL OR length(p_query) > 200 THEN
    RETURN canvas_private.failure('invalid_input'); END IF;
  WITH candidates AS MATERIALIZED (
    SELECT a.id, left(coalesce(nullif(a.name, ''), 'Untitled asset'), 200) AS name,
      left(coalesce(nullif(a.file_type, ''), 'application/octet-stream'), 128) AS file_type,
      a.file_size, a.is_public IS TRUE AS public_media,
      a.is_public IS FALSE AND starts_with(a.file_path, 'canvas-sources/') AS private_source
    FROM public.assets a WHERE a.site_id=p_site_id AND a.canvas_import_source_id IS NULL AND (p_after IS NULL OR a.id>p_after)
      AND (p_query='' OR strpos(lower(a.name),lower(p_query))>0)
    ORDER BY a.id LIMIT p_limit+1
  ), page AS MATERIALIZED (SELECT * FROM candidates ORDER BY id LIMIT p_limit)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'file_type',p.file_type,
      'file_size',p.file_size,'public_media',p.public_media,'insertable',
      CASE WHEN p.private_source THEN canvas_private.source_ready(p_site_id,p.id) ELSE false END) ||
      CASE WHEN c.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('import_copy_id',c.id) END ORDER BY p.id)
    FROM page p LEFT JOIN public.assets c ON p.public_media AND c.site_id=p_site_id AND c.user_id=(SELECT auth.uid())
      AND c.canvas_import_source_id=p.id AND c.is_public IS FALSE), '[]'::jsonb),
    'next', CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT id FROM page ORDER BY id DESC LIMIT 1) END,
    'can_upload', canvas_private.source_access(p_site_id,'insert') IS TRUE) INTO result;
  RETURN result;
END; $$;
NOTIFY pgrst, 'reload schema';
COMMIT;