-- Add select cardinality without converting records or changing relation cardinality.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- The field guards below are shared with many-link admission. Do not overwrite a
-- partial installation or unreviewed changes. Both reviewed lifecycle fences work.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('public.records_many_links_ready_v1()')
    AND md5(prosrc) = '4d1f105afc0910d2c5445256aaca42af' AND NOT prosecdef)
  THEN RAISE EXCEPTION 'Records multiselect requires the reviewed many-link capability migration'; END IF;
  IF public.records_many_links_ready_v1() IS NOT TRUE THEN
    RAISE EXCEPTION 'Records multiselect requires the complete Records writer contract';
  END IF;
END $$;

-- Pure value predicate: no table reads, coercion, normalization or order changes.
-- Exact legacy empty sentinels count as missing. Bound work before unnesting.
CREATE FUNCTION public.record_select_value_valid_v1(field jsonb, val jsonb, is_draft boolean)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF val IS NULL OR val IN ('null', '""', '[]') THEN
    RETURN is_draft OR NOT field @> '{"required":true}';
  END IF;
  IF jsonb_typeof(field->'options') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_typeof(val) = 'string' THEN RETURN field->'options' @> jsonb_build_array(val); END IF;
  IF NOT field @> '{"multiple":true}' OR jsonb_typeof(val) <> 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(val) > LEAST(200, jsonb_array_length(field->'options')) THEN RETURN false; END IF;
  RETURN (SELECT count(*) = count(DISTINCT item) AND bool_and(jsonb_typeof(item) = 'string')
          FROM jsonb_array_elements(val) items(item)) AND field->'options' @> val;
END;
$$;
REVOKE ALL ON FUNCTION public.record_select_value_valid_v1(jsonb,jsonb,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_select_value_valid_v1(jsonb,jsonb,boolean) TO authenticated, service_role;

-- In the checked-in schema record_field_edit_conflicts validates *template edits*,
-- not direct writes to records.data. The existing record trigger validates relations.
-- Add select-only admission; keep other types, single scalar writes and opaque keys alone.
CREATE FUNCTION public.validate_record_select_admission() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  fields jsonb;
  field jsonb;
  val jsonb;
  previous jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.category_id = NEW.category_id AND OLD.site_id = NEW.site_id THEN
    IF OLD.data IS NOT DISTINCT FROM NEW.data AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
    previous := OLD.data;
  END IF;
  -- Don't introduce a category requirement for historical uncategorized data updates.
  IF NEW.category_id IS NULL THEN RETURN NEW; END IF;
  -- record_trash_write_guard runs first. A repeatable snapshot must not admit
  -- an array against a template already narrowed by another writer.
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Record select admission requires READ COMMITTED' USING ERRCODE = '0A000';
  END IF;
  SELECT COALESCE(NULLIF(c.template_fields, 'null'::jsonb), '[]'::jsonb) INTO fields
    FROM public.record_categories c WHERE c.id = NEW.category_id AND c.site_id = NEW.site_id;
  IF jsonb_typeof(fields) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Record category not found or access denied' USING ERRCODE = '23514';
  END IF;
  FOR field IN SELECT f FROM jsonb_array_elements(fields) f WHERE f->>'type' = 'select' LOOP
    val := NEW.data->(field->>'name');
    IF field @> '{"multiple":true}' THEN
      IF NEW.data IS NOT NULL AND jsonb_typeof(NEW.data) NOT IN ('object','null') THEN
        RAISE EXCEPTION 'Record data must be an object' USING ERRCODE = '23514';
      END IF;
    ELSIF jsonb_typeof(val) IS DISTINCT FROM 'array' THEN
      CONTINUE;
    ELSIF val <> '[]' OR previous->(field->>'name') IS DISTINCT FROM val THEN
      RAISE EXCEPTION 'Single select does not accept arrays' USING ERRCODE = '23514';
    END IF;
    -- Only the exact old [] may remain after a downgrade. Check requiredness
    -- even for this sentinel and on a status-only transition out of draft.
    IF public.record_select_value_valid_v1(field, val, NEW.status IS NOT DISTINCT FROM 'draft') IS NOT TRUE THEN
      RAISE EXCEPTION 'Invalid or missing select value' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_record_select_admission() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER records_select_admission BEFORE INSERT OR UPDATE OF data, category_id, site_id, status ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.validate_record_select_admission();

-- Patch only the select branch, metadata check, and value-scan fast path of
-- the exact reviewed functions (preflight above). Leave their OIDs, owners,
-- ACLs, search paths, caller checks, null semantics and other types intact.
DO $patch$
DECLARE
  body text;
BEGIN
  body := pg_get_functiondef('public.record_field_edit_conflicts(jsonb,jsonb,jsonb,jsonb,boolean)'::regprocedure);
  EXECUTE replace(body,
    $old$RETURN jsonb_typeof(stored_value) <> 'string' OR NOT (next_field->'options' @> jsonb_build_array(stored_value));$old$,
    $new$RETURN NOT public.record_select_value_valid_v1(next_field, stored_value, is_draft);$new$);

  body := pg_get_functiondef('public.preserve_populated_record_field_contracts()'::regprocedure);
  body := replace(body, $old$    IF next_field->>'type' = 'select' THEN$old$,
    $new$    IF next_field ? 'multiple' AND (next_field->>'type' <> 'select' OR jsonb_typeof(next_field->'multiple') <> 'boolean') THEN
      RAISE EXCEPTION 'Multiple must be a boolean on a select field' USING ERRCODE = '23514';
    END IF;
    IF next_field->>'type' = 'select' THEN$new$);
  EXECUTE replace(body, $old$      AND (next_field->>'type' <> 'select' OR COALESCE(next_field->'options' @> (old_field->'options'), false))$old$,
    $new$      AND (next_field @> '{"multiple":true}') = (old_field @> '{"multiple":true}')
      AND (next_field->>'type' <> 'select' OR COALESCE(next_field->'options' @> (old_field->'options'), false))$new$);

  -- Keep every old many-link readiness check, including relation admission and
  -- both supported lifecycle guards. Pin the value helper now used by the
  -- schema guard as well: a drifted helper could permit an unsafe retype.
  body := pg_get_functiondef('public.records_many_links_ready_v1()'::regprocedure);
  EXECUTE replace(replace(body, 'd46db4779c7e2b9628cfd43716bf18c4', '3f136cb731de3ce18c6894ff9479b527'),
    $old$('preserve_populated_record_field_contracts()', '13984081d5b61c3c4c47a46cae61ff7a', true)$old$,
    $new$('preserve_populated_record_field_contracts()', '8f0380b0b52e84cc1709209af0a578e2', true),
      ('record_select_value_valid_v1(jsonb,jsonb,boolean)', '628dad669475ad01ab0b6a15e7382d2f', false)$new$);
END;
$patch$;

-- Older DBs accept unrecognized template metadata. Opt-in callers must get a
-- positive result as authenticated; do not infer readiness from the field JSON.
CREATE FUNCTION public.records_multiselect_ready_v1() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT public.records_many_links_ready_v1() IS TRUE AND EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.record_select_value_valid_v1(jsonb,jsonb,boolean)')
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ) AND EXISTS (
    SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = to_regclass('public.records') AND t.tgname = 'records_select_admission'
      AND p.oid = to_regprocedure('public.validate_record_select_admission()') AND NOT p.prosecdef
      AND md5(p.prosrc) = 'f4d65f30d0bf7337889b1ac94e66898e' AND t.tgtype = 23
      AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND t.tgqual IS NULL
      AND ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = t.tgrelid
                AND a.attnum = ANY(t.tgattr) ORDER BY a.attname) = ARRAY['category_id','data','site_id','status']
  );
$$;
REVOKE ALL ON FUNCTION public.records_multiselect_ready_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.records_multiselect_ready_v1() TO authenticated;

DO $$ BEGIN
  IF public.records_multiselect_ready_v1() IS NOT TRUE THEN
    RAISE EXCEPTION 'Records multiselect: installed functions or trigger bindings did not match the reviewed contract';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;