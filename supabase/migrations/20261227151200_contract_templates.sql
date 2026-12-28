BEGIN;
SET LOCAL lock_timeout='5s';

-- The templates app and embedded picker share the same library permissions.
CREATE POLICY library_screen ON public.sales_contract_library AS RESTRICTIVE FOR ALL TO authenticated
  USING ((public.read_workspace_screen_scope(site_id)->'blocked_screens' ? 'contractTemplates') IS FALSE)
  WITH CHECK ((public.read_workspace_screen_scope(site_id)->'blocked_screens' ? 'contractTemplates') IS FALSE);

CREATE FUNCTION sales_contract_private.valid_layout(layout jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE slot jsonb; f jsonb; signatures int:=0; has_signature boolean;
BEGIN
  IF jsonb_typeof(layout)<>'array' OR jsonb_array_length(layout)>12 THEN RETURN false; END IF;
  FOR slot IN SELECT value FROM jsonb_array_elements(layout) LOOP
    IF jsonb_typeof(slot)<>'object' OR slot-ARRAY['role','fields']<>'{}'::jsonb OR
       coalesce(slot->>'role','') NOT IN ('signer','approver','viewer','copy') OR
       jsonb_typeof(slot->'fields') IS DISTINCT FROM 'array' OR jsonb_array_length(slot->'fields')>12 THEN RETURN false; END IF;
    has_signature:=false;
    FOR f IN SELECT value FROM jsonb_array_elements(slot->'fields') LOOP
      IF slot->>'role'<>'signer' OR jsonb_typeof(f)<>'object' OR
        f-ARRAY['type','page','x','y','width','height']<>'{}'::jsonb OR
        coalesce(f->>'type','') NOT IN ('signature','initials','date','name','company','title','text','checkbox') OR
        EXISTS (SELECT FROM unnest(ARRAY['page','x','y','width','height']) k WHERE jsonb_typeof(f->k) IS DISTINCT FROM 'number'
          OR (f->>k)::numeric NOT BETWEEN 0 AND 100) OR
        (f->>'page')::numeric NOT BETWEEN 1 AND ceil(jsonb_array_length(layout)/6.0) OR
        (f->>'page')::numeric<>trunc((f->>'page')::numeric) OR (f->>'width')::numeric NOT BETWEEN 13 AND 95 OR
        (f->>'height')::numeric NOT BETWEEN 4 AND 25 OR (f->>'x')::numeric+(f->>'width')::numeric>100 OR
        (f->>'y')::numeric+(f->>'height')::numeric>100 THEN RETURN false; END IF;
      IF f->>'type'='signature' THEN signatures:=signatures+1; has_signature:=true; END IF;
    END LOOP;
    IF slot->>'role'='signer' AND NOT has_signature THEN RETURN false; END IF;
  END LOOP;
  RETURN jsonb_array_length(layout)=0 OR signatures BETWEEN 1 AND 16;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.valid_layout(jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION sales_contract_private.valid_layout(jsonb) TO authenticated;

ALTER TABLE public.sales_contract_library ADD COLUMN signing_layout jsonb NOT NULL DEFAULT '[]'
  CHECK (sales_contract_private.valid_layout(signing_layout) AND (kind='template' OR signing_layout='[]'));
ALTER TABLE public.sales_contracts ADD COLUMN signing_layout jsonb NOT NULL DEFAULT '[]'
  CHECK (sales_contract_private.valid_layout(signing_layout) AND
    (status='draft' OR signing_layout='[]' OR jsonb_array_length(signing_layout)=cardinality(recipients)));
GRANT INSERT(signing_layout),UPDATE(signing_layout) ON public.sales_contract_library,public.sales_contracts TO authenticated;

CREATE TABLE public.sales_contract_library_versions (
  site_id uuid NOT NULL, item_id uuid NOT NULL REFERENCES public.sales_contract_library(id), revision integer NOT NULL,
  title text NOT NULL, body text NOT NULL, status text NOT NULL, paper_size text NOT NULL,
  signing_layout jsonb NOT NULL, updated_at timestamptz NOT NULL,
  PRIMARY KEY(site_id,item_id,revision)
);
ALTER TABLE public.sales_contract_library_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_contract_library_versions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.sales_contract_library_versions TO authenticated;
CREATE POLICY library_history ON public.sales_contract_library_versions FOR SELECT TO authenticated USING (
  EXISTS (SELECT FROM public.sales_contract_library l WHERE l.site_id=sales_contract_library_versions.site_id AND l.id=item_id));
INSERT INTO public.sales_contract_library_versions
  SELECT site_id,id,revision,title,body,status,paper_size,signing_layout,updated_at FROM public.sales_contract_library;

CREATE FUNCTION sales_contract_private.capture_library() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.signing_layout IS DISTINCT FROM OLD.signing_layout AND
     (OLD.status<>'draft' OR NEW.status<>'draft') THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO public.sales_contract_library_versions VALUES
    (NEW.site_id,NEW.id,NEW.revision,NEW.title,NEW.body,NEW.status,NEW.paper_size,NEW.signing_layout,NEW.updated_at);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.capture_library() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER capture_library AFTER INSERT OR UPDATE ON public.sales_contract_library
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.capture_library();
COMMIT;