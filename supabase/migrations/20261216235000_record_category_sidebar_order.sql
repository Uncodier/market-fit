BEGIN;
SET LOCAL lock_timeout = '3s';

-- Don't advertise the new column to the UI unless sibling membership and
-- category versions can be coordinated with other Records mutations.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid = 'public.record_categories'::regclass AND relrowsecurity)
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
    RAISE EXCEPTION 'Sidebar ordering requires reviewed category lifecycle/version triggers and RLS';
  END IF;
END $$;

ALTER TABLE public.record_categories ADD COLUMN sidebar_position integer
  CHECK (sidebar_position >= 0);
GRANT UPDATE (sidebar_position) ON public.record_categories TO authenticated;

-- No backfill. The existing (site_id, parent_category_id) index serves sibling reads.
CREATE FUNCTION public.reorder_record_categories_v1(
  p_site_id uuid, p_parent_id uuid, p_expected_ids uuid[], p_ordered_ids uuid[]
) RETURNS TABLE (id uuid, sidebar_position integer, previous_updated_at timestamptz, updated_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_count integer := cardinality(p_expected_ids);
  v_current uuid[];
  v_last bigint;
  v_changed integer;
  v_written integer;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') <> 'false'
    OR p_site_id IS NULL OR public.user_can(p_site_id, 'update') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot reorder categories' USING ERRCODE = '42501';
  END IF;
  IF v_count IS NULL OR v_count NOT BETWEEN 2 AND 1000 OR cardinality(p_ordered_ids) IS DISTINCT FROM v_count
    OR array_ndims(p_expected_ids) IS DISTINCT FROM 1 OR array_ndims(p_ordered_ids) IS DISTINCT FROM 1
    OR array_lower(p_expected_ids, 1) <> 1 OR array_lower(p_ordered_ids, 1) <> 1 THEN
    RAISE EXCEPTION 'Invalid sibling order' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_expected_ids) x) <> v_count
    OR (SELECT count(DISTINCT x) FROM unnest(p_ordered_ids) x) <> v_count
    OR NOT p_expected_ids @> p_ordered_ids THEN
    RAISE EXCEPTION 'Invalid sibling order' USING ERRCODE = '22023';
  END IF;

  -- Serialize with category create, edit, reparent and trash, not just competing drags.
  -- Both reviewed trigger bodies use this same site key. The deployed original
  -- does not have a private fence helper. Never change its other writers or wait
  -- behind a holder, and only compare the sibling set with a fresh snapshot.
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Sidebar ordering requires READ COMMITTED' USING ERRCODE = '0A000';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('records-trash:' || p_site_id::text, 0)) THEN
    RAISE EXCEPTION 'Category order is busy' USING ERRCODE = '40001';
  END IF;
  IF p_parent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.record_categories c
    WHERE c.id = p_parent_id AND c.site_id = p_site_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Parent unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(s.id ORDER BY s.sidebar_position NULLS LAST, s.created_at NULLS LAST, s.id)
    INTO v_current FROM (SELECT c.id, c.sidebar_position, c.created_at FROM public.record_categories c
      WHERE c.site_id = p_site_id AND c.parent_category_id IS NOT DISTINCT FROM p_parent_id AND c.deleted_at IS NULL
      LIMIT 1001) s;
  IF v_current IS DISTINCT FROM p_expected_ids THEN
    RAISE EXCEPTION 'Sibling order changed' USING ERRCODE = '40001';
  END IF;
  IF v_current = p_ordered_ids THEN RETURN; END IF;

  SELECT max(o.n) INTO v_last FROM unnest(p_ordered_ids) WITH ORDINALITY o(category_id, n)
    JOIN public.record_categories c ON c.id = o.category_id
    WHERE c.sidebar_position IS NOT NULL OR p_expected_ids[o.n] <> o.category_id;
  -- Lock admission above guarantees that membership, versions and positions do not
  -- race lifecycle writes. Compare the update count too: RLS must never partially reorder.
  SELECT count(*) INTO v_changed FROM unnest(p_ordered_ids) WITH ORDINALITY o(category_id, n)
    JOIN public.record_categories c ON c.id = o.category_id
    WHERE o.n <= v_last AND c.sidebar_position IS DISTINCT FROM (o.n - 1)::integer;
  -- A legacy UPDATE can hold a row lock *before* its trigger takes the site
  -- lock. Do not wait for that row while holding the site lock (lock inversion).
  BEGIN
    PERFORM c.id FROM unnest(p_ordered_ids) WITH ORDINALITY o(category_id, n)
      JOIN public.record_categories c ON c.id = o.category_id
      WHERE o.n <= v_last AND c.sidebar_position IS DISTINCT FROM (o.n - 1)::integer
      ORDER BY c.id FOR NO KEY UPDATE OF c NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'Category order is busy' USING ERRCODE = '40001';
  END;
  RETURN QUERY WITH changes AS MATERIALIZED (
    SELECT c.id, c.updated_at AS old_version, (o.n - 1)::integer AS pos
    FROM unnest(p_ordered_ids) WITH ORDINALITY o(category_id, n) JOIN public.record_categories c ON c.id = o.category_id
    WHERE o.n <= v_last AND c.sidebar_position IS DISTINCT FROM (o.n - 1)::integer
  ) UPDATE public.record_categories c SET sidebar_position = s.pos FROM changes s
    WHERE c.id = s.id AND c.site_id = p_site_id AND c.parent_category_id IS NOT DISTINCT FROM p_parent_id AND c.deleted_at IS NULL
    RETURNING c.id, c.sidebar_position, s.old_version, c.updated_at;
  GET DIAGNOSTICS v_written = ROW_COUNT;
  IF v_written <> v_changed THEN RAISE EXCEPTION 'Cannot reorder categories' USING ERRCODE = '42501'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.reorder_record_categories_v1(uuid, uuid, uuid[], uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.reorder_record_categories_v1(uuid, uuid, uuid[], uuid[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;