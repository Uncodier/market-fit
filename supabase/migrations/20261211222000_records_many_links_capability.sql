BEGIN;

-- An older installation has functions and triggers with the SAME names. Pin
-- reviewed pg_proc.prosrc bodies, not migration history. The two supported
-- trash guards use either the original site fence or its concurrency revision.
-- A future guard change must update this versioned contract in a forward migration.
CREATE FUNCTION public.records_many_links_ready_v1() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT NOT EXISTS (
    SELECT FROM (VALUES
      ('record_field_edit_conflicts(jsonb,jsonb,jsonb,jsonb,boolean)', 'd46db4779c7e2b9628cfd43716bf18c4', false),
      ('preserve_populated_record_field_contracts()', '13984081d5b61c3c4c47a46cae61ff7a', true),
      ('validate_records_relation_admission()', '54dcdadb76eb0c31a087458eb50e49ce', false),
      ('canonicalize_record_relation_assignments()', 'd106330d3a9b724b1c7a84670e00faf8', false),
      ('record_relation_history_page(uuid,text,uuid,uuid)', 'b71ee8d6b4611667c1cbac3cf4b91971', false),
      ('save_record_at_template(uuid,timestamptz,uuid,uuid,jsonb,jsonb)', '095277c2906d97a5bc42a6ac725dc0bd', false),
      ('advance_record_category_version()', 'ebfc590cc1ded68a56470d64de39b7da', false)
    ) AS expected(signature, body_hash, definer)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure('public.' || expected.signature)
    WHERE p.oid IS NULL OR md5(p.prosrc) <> expected.body_hash OR p.prosecdef <> expected.definer OR p.proisstrict
  ) AND has_function_privilege('authenticated', to_regprocedure('public.record_relation_history_page(uuid,text,uuid,uuid)'), 'EXECUTE') IS TRUE
  AND has_function_privilege('authenticated', to_regprocedure('public.save_record_at_template(uuid,timestamptz,uuid,uuid,jsonb,jsonb)'), 'EXECUTE') IS TRUE
  AND EXISTS (SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.guard_record_trash_writes()') AND NOT p.prosecdef AND (
    md5(p.prosrc) = '04263df1bd6c4c2df97946371613d135' OR (
      md5(p.prosrc) = 'ab3eb758ee99a8a5814415505133e408' AND NOT EXISTS (
        SELECT FROM (VALUES ('fence(uuid,boolean,boolean)', 'c51766054d4bb6e931f44c9039e1891b'),
          ('fence_record(uuid)', '60b06fefc1a0dad1658977a4953bbe12')) AS f(signature, body_hash)
        LEFT JOIN pg_proc helper ON helper.oid = to_regprocedure('records_lock_private.' || f.signature)
        WHERE helper.oid IS NULL OR md5(helper.prosrc) <> f.body_hash OR helper.prosecdef
          OR NOT has_function_privilege('authenticated', helper.oid, 'EXECUTE')
      )
    )
  ))
  AND NOT EXISTS (
    SELECT FROM (VALUES
      ('records', 'records_relation_admission', 'validate_records_relation_admission()', 23, ARRAY['category_id','relations','site_id','status']),
      ('records', 'records_relation_canonicalize', 'canonicalize_record_relation_assignments()', 23, ARRAY['category_id','relations','site_id']),
      ('record_categories', 'record_category_field_contracts', 'preserve_populated_record_field_contracts()', 23, ARRAY['template_fields']),
      ('record_categories', 'records_many_links_write_gate', 'require_records_many_links_ready()', 23, ARRAY['template_fields']),
      ('record_categories', 'zz_records_category_version', 'advance_record_category_version()', 19, ARRAY[]::text[]),
      ('records', 'record_trash_write_guard', 'guard_record_trash_writes()', 23, ARRAY[]::text[]),
      ('record_categories', 'category_trash_write_guard', 'guard_record_trash_writes()', 23, ARRAY[]::text[])
    ) AS expected(rel, trigger_name, signature, event_mask, columns)
    WHERE NOT EXISTS (
      SELECT FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || expected.rel)
        AND t.tgname = expected.trigger_name AND t.tgfoid = to_regprocedure('public.' || expected.signature)
        AND t.tgenabled IN ('O', 'A') AND NOT t.tgisinternal AND t.tgqual IS NULL
        -- Before bulk Trash, the category guard also handled DELETE (31).
        AND (t.tgtype = expected.event_mask OR (expected.trigger_name = 'category_trash_write_guard' AND t.tgtype = 31)) AND ARRAY(
          SELECT a.attname::text FROM pg_attribute a
          WHERE a.attrelid = t.tgrelid AND a.attnum = ANY(t.tgattr) ORDER BY a.attname
        ) = expected.columns
    )
  );
$$;
REVOKE ALL ON FUNCTION public.records_many_links_ready_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.records_many_links_ready_v1() TO authenticated;

-- Recheck inside the write as well: a direct table writer or stale app probe
-- must not configure an unsupported template after this migration is installed.
CREATE FUNCTION public.require_records_many_links_ready() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.template_fields @> '[{"relationCardinality":"many"}]'::jsonb THEN
    IF public.records_many_links_ready_v1() IS NOT TRUE THEN
      RAISE EXCEPTION 'Multiple links are unavailable. Verify the Records database migrations.' USING ERRCODE = '0A000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_records_many_links_ready() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER records_many_links_write_gate BEFORE INSERT OR UPDATE OF template_fields ON public.record_categories
  FOR EACH ROW EXECUTE FUNCTION public.require_records_many_links_ready();

NOTIFY pgrst, 'reload schema';
COMMIT;