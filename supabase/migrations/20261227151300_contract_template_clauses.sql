BEGIN;
SET LOCAL lock_timeout='5s';

-- Ordered references with a verified immutable source and optional local text.
-- Existing plain text has no provenance: never guess links by matching strings.
ALTER TABLE public.sales_contract_library ADD COLUMN clauses jsonb NOT NULL DEFAULT '[]';
ALTER TABLE public.sales_contract_library_versions ADD COLUMN clauses jsonb NOT NULL DEFAULT '[]';
GRANT INSERT(clauses),UPDATE(clauses) ON public.sales_contract_library TO authenticated;
CREATE INDEX contract_template_clause_usage ON public.sales_contract_library USING gin(clauses jsonb_path_ops)
  WHERE kind='template';

CREATE FUNCTION sales_contract_private.check_template_clauses() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  link jsonb; source_id uuid; pinned integer; seen uuid[]:='{}'; previous jsonb:='[]';
  total integer:=length(NEW.body); selected_text text;
BEGIN
  IF TG_OP='UPDATE' THEN
    previous:=OLD.clauses;
    IF NEW.status<>'draft' OR OLD.status<>'draft' THEN
      IF NEW.clauses IS DISTINCT FROM previous THEN RAISE invalid_parameter_value; END IF;
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.clauses='[]' THEN RETURN NEW; END IF;
  IF NEW.kind<>'template' OR jsonb_typeof(NEW.clauses)<>'array' OR jsonb_array_length(NEW.clauses)>50
    THEN RAISE invalid_parameter_value; END IF;
  FOR link IN SELECT value FROM jsonb_array_elements(NEW.clauses) LOOP
    IF jsonb_typeof(link)<>'object' OR NOT link ?& ARRAY['id','revision','title','body','required','custom'] OR
       link-ARRAY['id','revision','title','body','required','custom']<>'{}'::jsonb OR
       jsonb_typeof(link->'required')<>'boolean' OR jsonb_typeof(link->'custom') NOT IN ('null','string') OR
       jsonb_typeof(link->'revision')<>'number' OR jsonb_typeof(link->'title')<>'string' OR jsonb_typeof(link->'body')<>'string'
      THEN RAISE invalid_parameter_value; END IF;
    source_id:=(link->>'id')::uuid;
    pinned:=(link->>'revision')::integer;
    IF source_id IS NULL OR source_id::text<>link->>'id' OR source_id=ANY(seen) THEN RAISE invalid_parameter_value; END IF;
    seen:=array_append(seen,source_id);
    -- The caller must be able to read the source under the same site's RLS.
    -- Previously pinned versions remain usable when the source is revised.
    IF NOT EXISTS (
      SELECT FROM public.sales_contract_library l JOIN public.sales_contract_library_versions v
        ON v.site_id=l.site_id AND v.item_id=l.id
      WHERE l.site_id=NEW.site_id AND l.kind='clause' AND l.id=source_id AND v.revision=pinned
        AND v.status='approved' AND v.title=link->>'title' AND v.body=link->>'body'
        AND ((l.status='approved' AND l.revision=pinned) OR
          previous @> jsonb_build_array(jsonb_build_object('id',source_id,'revision',pinned)) OR
          -- A duplicate can retain an accessible template's exact pinned version.
          (TG_OP='INSERT' AND EXISTS (SELECT FROM public.sales_contract_library t
            WHERE t.site_id=NEW.site_id AND t.kind='template' AND t.status IN ('draft','approved')
              AND t.clauses @> jsonb_build_array(jsonb_build_object('id',source_id,'revision',pinned)))))
    ) THEN RAISE invalid_parameter_value; END IF;
    selected_text:=coalesce(link->>'custom',link->>'body');
    IF length(selected_text) NOT BETWEEN 1 AND 8000 OR selected_text !~ '[^[:space:]]' OR
      selected_text ~* '(https?://|data:.*;base64,|[^[:space:]]@[^[:space:]])' THEN RAISE invalid_parameter_value; END IF;
    total:=total+2+length(selected_text);
    IF total>30000 THEN RAISE invalid_parameter_value; END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.check_template_clauses() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER validate_template_clauses BEFORE INSERT OR UPDATE ON public.sales_contract_library
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.check_template_clauses();

CREATE OR REPLACE FUNCTION sales_contract_private.capture_library() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.signing_layout IS DISTINCT FROM OLD.signing_layout AND
     (OLD.status<>'draft' OR NEW.status<>'draft') THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO public.sales_contract_library_versions
    (site_id,item_id,revision,title,body,status,paper_size,signing_layout,updated_at,clauses)
    VALUES(NEW.site_id,NEW.id,NEW.revision,NEW.title,NEW.body,NEW.status,NEW.paper_size,NEW.signing_layout,NEW.updated_at,NEW.clauses);
  RETURN NEW;
END $$;
COMMIT;