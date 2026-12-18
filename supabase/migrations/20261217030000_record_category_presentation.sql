BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- Narrow updates use the existing category policies, trash guards and optimistic
-- version trigger. Do not expose a partial installation as a header capability.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.record_categories'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.record_categories'::regclass
      AND tgfoid='public.advance_record_category_version()'::regprocedure AND tgenabled IN ('O','A')
      AND tgtype=19 AND tgqual IS NULL AND tgattr::text='') THEN
    RAISE EXCEPTION 'Category presentation requires category RLS and versioned writes';
  END IF;
END $$;
ALTER TABLE public.record_categories ADD COLUMN cover_preset text
  CHECK (cover_preset IN ('slate','sage','sand','mist','dusk','dawn'));
GRANT UPDATE (cover_preset) ON public.record_categories TO authenticated;

-- Not a Data API schema. Public RPCs expose neither author UUIDs nor a way to
-- supply one. No second site_id that could drift away from the owning category.
CREATE SCHEMA records_presentation_private;
REVOKE ALL ON SCHEMA records_presentation_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA records_presentation_private TO authenticated;
CREATE TABLE records_presentation_private.category_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.record_categories(id) ON DELETE CASCADE,
  author_id uuid NOT NULL DEFAULT auth.uid(),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000 AND body ~ '[^[:space:]]'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX category_comments_latest ON records_presentation_private.category_comments(category_id, created_at DESC, id DESC);
ALTER TABLE records_presentation_private.category_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON records_presentation_private.category_comments FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT (category_id, body) ON records_presentation_private.category_comments TO authenticated;
CREATE POLICY visible_category ON records_presentation_private.category_comments FOR SELECT TO authenticated USING (
  (SELECT auth.uid()) IS NOT NULL
  AND COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') = 'false'
  AND EXISTS (SELECT FROM public.record_categories c WHERE c.id = category_id AND c.deleted_at IS NULL)
);
CREATE POLICY writable_category ON records_presentation_private.category_comments FOR INSERT TO authenticated WITH CHECK (
  author_id = (SELECT auth.uid())
  AND COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') = 'false'
  -- Unlike the FK's key-share lock, this conflicts with metadata-only Trash
  -- updates too. Admit before Trash or refuse; never append to a deleted row.
  AND EXISTS (SELECT FROM public.record_categories c WHERE c.id = category_id AND c.deleted_at IS NULL
    AND public.user_can(c.site_id, 'update') FOR SHARE OF c NOWAIT)
);

CREATE FUNCTION public.list_record_category_comments_v1(p_category_id uuid)
RETURNS TABLE (id uuid, body text, created_at timestamptz, is_mine boolean)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') <> 'false'
    OR NOT EXISTS (SELECT FROM public.record_categories c WHERE c.id=p_category_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Category unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT m.id, m.body, m.created_at, m.author_id=auth.uid()
    FROM records_presentation_private.category_comments m WHERE m.category_id=p_category_id
    ORDER BY m.created_at DESC, m.id DESC LIMIT 50;
END $$;

CREATE FUNCTION public.add_record_category_comment_v1(p_category_id uuid, p_body text)
RETURNS TABLE (id uuid, body text, created_at timestamptz, is_mine boolean)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO records_presentation_private.category_comments AS m (category_id, body) VALUES (p_category_id, p_body)
    RETURNING m.id, m.body, m.created_at, m.author_id=auth.uid();
$$;
REVOKE ALL ON FUNCTION public.list_record_category_comments_v1(uuid), public.add_record_category_comment_v1(uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_record_category_comments_v1(uuid), public.add_record_category_comment_v1(uuid,text) TO authenticated;

-- Most targets have soft Trash only. Do not install the blocked bulk migration.
-- Where Empty exists, admit exactly this new category-owned leaf. Keep the
-- original checks on ALL incoming edges, DELETE triggers and other dependents.
DO $$
DECLARE
  guard regprocedure := to_regprocedure('records_lock_private.check_empty_dependencies()');
  purge regprocedure := to_regprocedure('public.empty_record_trash(uuid)');
  definition text;
  leaf text := '''records_presentation_private.category_comments''::regclass';
BEGIN
  IF guard IS NULL AND purge IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=purge AND md5(prosrc)='ca5d8911482b84cd6a1b918ba7831d2a')
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=guard AND md5(prosrc)='a1de8fb06613b1fc62f73d25d5082949' AND NOT prosecdef) THEN
    RAISE EXCEPTION 'Review the installed Empty Trash dependency guard before enabling category comments';
  END IF;
  definition := pg_get_functiondef(guard);
  definition := replace(definition, '  -- Do not execute an unaudited DELETE hook',
    '  LOCK TABLE records_presentation_private.category_comments IN ROW EXCLUSIVE MODE;' || chr(10) || '  -- Do not execute an unaudited DELETE hook');
  definition := replace(definition, '''public.record_embedding_jobs''::regclass)', '''public.record_embedding_jobs''::regclass,' || leaf || ')');
  definition := replace(definition, 'WITH expected(child, definition) AS (VALUES', 'WITH expected(child, definition) AS (VALUES' || chr(10) ||
    '      (' || leaf || ', ''FOREIGN KEY (category_id) REFERENCES public.record_categories(id) ON DELETE CASCADE''),');
  EXECUTE definition;
  PERFORM records_lock_private.check_empty_dependencies();
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;