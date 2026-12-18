BEGIN;
SET LOCAL lock_timeout = '3s';

-- Share the existing sidebar/trash fence, without requiring the blocked lock
-- redesign. Refuse to rely on an absent or incompatible writer/version guard.
DO $$ BEGIN
  IF to_regprocedure('public.reorder_record_categories_v1(uuid,uuid,uuid[],uuid[])') IS NULL
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid = 'public.record_categories'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.record_categories'::regclass AND t.tgname = 'zz_records_category_version'
        AND p.oid = to_regprocedure('public.advance_record_category_version()') AND NOT p.prosecdef
        AND md5(p.prosrc) = 'ebfc590cc1ded68a56470d64de39b7da' AND t.tgtype = 19
        AND t.tgenabled IN ('O','A') AND t.tgqual IS NULL AND t.tgattr::text = '')
    OR NOT EXISTS (SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'public.record_categories'::regclass AND t.tgname = 'category_trash_write_guard'
        AND p.oid = to_regprocedure('public.guard_record_trash_writes()') AND NOT p.prosecdef
        AND t.tgtype IN (23,31) AND t.tgenabled IN ('O','A') AND t.tgqual IS NULL AND t.tgattr::text = ''
        AND (md5(p.prosrc) = '04263df1bd6c4c2df97946371613d135' OR (md5(p.prosrc) = 'ab3eb758ee99a8a5814415505133e408'
          AND EXISTS (SELECT FROM pg_proc f WHERE f.oid = to_regprocedure('records_lock_private.fence(uuid,boolean,boolean)')
            AND NOT f.prosecdef AND md5(f.prosrc) = 'c51766054d4bb6e931f44c9039e1891b')))) THEN
    RAISE EXCEPTION 'Category moves require sidebar ordering and reviewed category lifecycle/version triggers and RLS';
  END IF;
END $$;

-- Guard all parent changes, including direct writes and the template editor.
-- The earlier category_trash_write_guard already owns the exclusive site lock.
CREATE FUNCTION public.guard_record_category_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE rooted boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.parent_category_id IS NOT DISTINCT FROM OLD.parent_category_id THEN RETURN NEW; END IF;
    -- Ordinals belong to one sibling group. Rejoin the new group's unpositioned
    -- tail in its canonical (created_at, id) order, without rewriting siblings.
    NEW.sidebar_position := NULL;
  END IF;
  IF NEW.parent_category_id IS NULL THEN RETURN NEW; END IF;
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Category moves require READ COMMITTED' USING ERRCODE = '0A000';
  END IF;
  -- Only accept a path to a visible, active same-site root that does not pass
  -- through NEW.id. UNION terminates even on an already-corrupt destination.
  WITH RECURSIVE ancestors(id, parent_id) AS (
    SELECT c.id, c.parent_category_id FROM public.record_categories c
      WHERE c.site_id = NEW.site_id AND c.deleted_at IS NULL AND c.id = NEW.parent_category_id AND c.id <> NEW.id
    UNION
    SELECT c.id, c.parent_category_id FROM ancestors a JOIN public.record_categories c ON c.id = a.parent_id
      WHERE c.site_id = NEW.site_id AND c.deleted_at IS NULL AND c.id <> NEW.id
  ) SELECT EXISTS (SELECT FROM ancestors WHERE parent_id IS NULL) INTO rooted;
  IF NOT rooted THEN RAISE EXCEPTION 'Invalid category parent' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_record_category_parent() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER records_category_parent_guard BEFORE INSERT OR UPDATE OF parent_category_id ON public.record_categories
  FOR EACH ROW EXECUTE FUNCTION public.guard_record_category_parent();

CREATE FUNCTION public.reparent_record_category_v1(
  p_site_id uuid, p_category_id uuid, p_parent_id uuid, p_category_version timestamptz, p_parent_version timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE current_version timestamptz; old_parent uuid; moved uuid;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') <> 'false'
    OR p_site_id IS NULL OR public.user_can(p_site_id, 'update') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot move category' USING ERRCODE = '42501';
  END IF;
  IF p_category_id IS NULL OR p_parent_id IS NULL OR p_category_id = p_parent_id
    OR p_category_version IS NULL OR p_parent_version IS NULL THEN
    RAISE EXCEPTION 'Invalid category move' USING ERRCODE = '22023';
  END IF;
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Category moves require READ COMMITTED' USING ERRCODE = '0A000';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('records-trash:' || p_site_id::text, 0)) THEN
    RAISE EXCEPTION 'Category tree is busy' USING ERRCODE = '40001';
  END IF;
  -- A legacy category writer may already own a tuple before taking the site
  -- lock. Do not wait on that tuple with the site lock held (including the FK).
  SELECT c.updated_at INTO current_version FROM public.record_categories c
    WHERE c.id = p_parent_id AND c.site_id = p_site_id AND c.deleted_at IS NULL FOR KEY SHARE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category unavailable' USING ERRCODE = '42501'; END IF;
  IF current_version IS DISTINCT FROM p_parent_version THEN RAISE EXCEPTION 'Parent changed' USING ERRCODE = '40001'; END IF;
  SELECT c.updated_at, c.parent_category_id INTO current_version, old_parent FROM public.record_categories c
    WHERE c.id = p_category_id AND c.site_id = p_site_id AND c.deleted_at IS NULL FOR NO KEY UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category unavailable' USING ERRCODE = '42501'; END IF;
  IF current_version IS DISTINCT FROM p_category_version THEN RAISE EXCEPTION 'Category changed' USING ERRCODE = '40001'; END IF;
  IF old_parent = p_parent_id THEN RAISE EXCEPTION 'Already a child' USING ERRCODE = '22023'; END IF;

  UPDATE public.record_categories c SET parent_category_id = p_parent_id
    WHERE c.id = p_category_id AND c.site_id = p_site_id AND c.updated_at = p_category_version AND c.deleted_at IS NULL
    RETURNING c.id INTO moved;
  IF moved IS NULL THEN RAISE EXCEPTION 'Cannot move category' USING ERRCODE = '42501'; END IF;
  RETURN moved;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'Category tree is busy' USING ERRCODE = '40001';
END;
$$;
REVOKE ALL ON FUNCTION public.reparent_record_category_v1(uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.reparent_record_category_v1(uuid,uuid,uuid,timestamptz,timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;