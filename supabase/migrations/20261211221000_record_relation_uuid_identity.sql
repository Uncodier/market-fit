BEGIN;

-- PostgreSQL fires same-event triggers in name order. Admission sees the actual
-- input (including duplicate IDs); only then canonicalize assigned UUIDs. Do
-- not change record_row_access, opaque keys, empty sentinels or untouched rows.
CREATE FUNCTION public.canonicalize_record_relation_assignments() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  previous jsonb;
  field_name text;
  val jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.category_id = OLD.category_id AND NEW.site_id = OLD.site_id THEN
    previous := OLD.relations;
    IF previous IS NOT DISTINCT FROM NEW.relations THEN RETURN NEW; END IF;
  END IF;
  FOR field_name IN
    SELECT f->>'name' FROM public.record_categories c,
      LATERAL jsonb_array_elements(NULLIF(c.template_fields, 'null'::jsonb)) f
    WHERE c.id = NEW.category_id AND c.site_id = NEW.site_id AND f->>'type' = 'relation'
  LOOP
    val := NEW.relations->field_name;
    IF val IS NULL OR val IN ('null', '""', '[]') OR val = previous->field_name THEN CONTINUE; END IF;
    -- Legacy source RLS compares top-level scalar assignments as JSON. Merely
    -- resubmitting the same UUID must not change who can read that source.
    IF jsonb_typeof(val) = 'string' AND jsonb_typeof(previous->field_name) = 'string'
      AND lower(val::text) = lower((previous->field_name)::text) THEN
      NEW.relations := jsonb_set(NEW.relations, ARRAY[field_name], previous->field_name);
      CONTINUE;
    END IF;
    -- Admission guarantees a UUID string or a bounded array of UUID strings.
    NEW.relations := jsonb_set(NEW.relations, ARRAY[field_name], lower(val::text)::jsonb);
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.canonicalize_record_relation_assignments() FROM PUBLIC, authenticated, anon;
CREATE TRIGGER records_relation_canonicalize BEFORE INSERT OR UPDATE OF relations, category_id, site_id ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.canonicalize_record_relation_assignments();

-- Keyset pagination on source IDs. Field names are JSON keys, never SQL or
-- PostgREST paths. The caller's readable category determines site and shape;
-- records remain subject to all assigned-only, location and other source RLS.
CREATE FUNCTION public.record_relation_history_page(
  p_category_id uuid, p_field text, p_target_id uuid, p_after_id uuid DEFAULT NULL
) RETURNS SETOF public.records
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  source_site uuid;
  shape text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF p_field IS NULL OR length(p_field) NOT BETWEEN 1 AND 240 OR p_target_id IS NULL THEN
    RAISE EXCEPTION 'Invalid history subject' USING ERRCODE = '22023';
  END IF;
  SELECT c.site_id, CASE WHEN f ? 'relationCardinality' THEN f->>'relationCardinality' ELSE 'one' END
    INTO source_site, shape FROM public.record_categories c,
      LATERAL jsonb_array_elements(NULLIF(c.template_fields, 'null'::jsonb)) f
    WHERE c.id = p_category_id AND c.deleted_at IS NULL AND f->>'name' = p_field AND f->>'type' = 'relation';
  IF source_site IS NULL OR shape IS NULL OR shape NOT IN ('one', 'many') THEN
    RAISE EXCEPTION 'Unknown relation field or access denied' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY SELECT r.* FROM public.records r
    WHERE r.category_id = p_category_id AND r.site_id = source_site AND r.deleted_at IS NULL
      AND (p_after_id IS NULL OR r.id > p_after_id)
      AND CASE WHEN shape = 'one' THEN lower(r.relations->>p_field) = p_target_id::text
               WHEN jsonb_typeof(r.relations->p_field) = 'array' THEN jsonb_array_length(r.relations->p_field) <= 100 AND EXISTS (
                 SELECT 1 FROM jsonb_array_elements_text(r.relations->p_field) v WHERE lower(v) = p_target_id::text
               ) ELSE false END
    ORDER BY r.id LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.record_relation_history_page(uuid,text,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_relation_history_page(uuid,text,uuid,uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;