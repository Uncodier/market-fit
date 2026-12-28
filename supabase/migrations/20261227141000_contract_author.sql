BEGIN;
SET LOCAL lock_timeout='5s';

-- Private site library, not published documents. No customer, signature, billing
-- or storage references. Approval is tied to one exact revision of the text.
CREATE TABLE public.sales_contract_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  kind text NOT NULL CHECK (kind IN ('template','clause')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title ~ '[^[:space:]]'),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 30000 AND body ~ '[^[:space:]]'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','archived')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  expected_revision integer CHECK (expected_revision IS NULL),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  updated_by uuid NOT NULL DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz,
  CHECK ((status='approved')=(approved_by IS NOT NULL) AND (approved_by IS NULL)=(approved_at IS NULL)),
  CHECK (kind<>'clause' OR length(body)<=8000),
  CHECK ((title || ' ' || body) !~* '(https?://|data:.*;base64,|[^[:space:]]@[^[:space:]])')
);
CREATE INDEX sales_contract_library_list ON public.sales_contract_library(site_id,kind,status,title,id);
ALTER TABLE public.sales_contract_library ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_contract_library FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT, INSERT(site_id,kind,title,body), UPDATE(title,body,status,expected_revision)
  ON public.sales_contract_library TO authenticated;
CREATE POLICY library_read ON public.sales_contract_library FOR SELECT TO authenticated
  USING (public.sales_contract_access(site_id));
CREATE POLICY library_create ON public.sales_contract_library FOR INSERT TO authenticated
  WITH CHECK (public.sales_contract_access(site_id) AND public.user_can(site_id,'insert')
    AND created_by=auth.uid() AND status='draft');
CREATE POLICY library_edit ON public.sales_contract_library FOR UPDATE TO authenticated
  USING (public.sales_contract_access(site_id) AND public.user_can(site_id,'update') AND status<>'archived')
  WITH CHECK (public.sales_contract_access(site_id) AND public.user_can(site_id,'update') AND updated_by=auth.uid());

CREATE FUNCTION sales_contract_private.revise_library() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NEW.expected_revision IS DISTINCT FROM OLD.revision THEN RAISE serialization_failure; END IF;
  -- Editing approved text requires withdrawing approval first. Do not let
  -- a single PostgREST update substitute content while approving or retiring it.
  IF OLD.status='archived' OR (OLD.status='approved' AND NEW.status='approved')
     OR (NEW.status<>OLD.status AND (NEW.title,NEW.body) IS DISTINCT FROM (OLD.title,OLD.body)) THEN
    RAISE invalid_parameter_value;
  END IF;
  NEW.expected_revision:=NULL;
  NEW.revision:=OLD.revision+1;
  NEW.updated_by:=auth.uid();
  NEW.updated_at:=clock_timestamp();
  NEW.approved_by:=CASE WHEN NEW.status='approved' THEN NEW.updated_by END;
  NEW.approved_at:=CASE WHEN NEW.status='approved' THEN NEW.updated_at END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.revise_library() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER revise_library BEFORE UPDATE ON public.sales_contract_library
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.revise_library();

-- One RLS-scoped snapshot using the same arithmetic and eligibility as draft
-- preparation. Only line labels and recurrence go to the model; never prices.
CREATE FUNCTION public.sales_contract_author_quote(p_site uuid,p_quote uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT jsonb_build_object('currency',q.currency,'total',q.total::text,'lines',items.lines,
    'snapshot',encode(sha256(convert_to(jsonb_build_array(q.id,q.lead_id,q.deal_id,q.valid_until,
      q.currency,q.total,q.subtotal,q.discount_total,q.tax_total,items.terms)::text,'UTF8')),'hex'))
  FROM public.quotations q
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('name',i.name,'recurring',c.is_recurring) ORDER BY i.id) lines,
      jsonb_agg(jsonb_build_array(i.id,i.catalog_item_id,i.name,i.quantity,i.unit_price,c.is_recurring) ORDER BY i.id) terms
    FROM public.quotation_items i
    LEFT JOIN public.catalog_items c ON c.id=i.catalog_item_id AND c.site_id=p_site
    WHERE i.quotation_id=q.id
    HAVING count(*) BETWEEN 1 AND 100 AND bool_and((i.name IS NULL OR length(i.name)<=240)
      AND i.quantity IS NOT NULL AND i.quantity>0
      AND i.unit_price IS NOT NULL AND i.unit_price>=0 AND (i.catalog_item_id IS NULL OR c.id IS NOT NULL))
      AND round(sum(i.quantity*i.unit_price),2)=q.subtotal
  ) items
  WHERE q.id=p_quote AND q.site_id=p_site AND q.status='accepted' AND q.purpose='sales'
    AND sales_contract_private.visible(p_site,q.lead_id,q.deal_id,q.id,NULL)
    AND (q.valid_until IS NULL OR q.valid_until>now()) AND q.currency ~ '^[A-Z]{3}$'
    AND q.total>=0 AND q.total<'Infinity'::numeric
    AND round(q.subtotal-coalesce(q.discount_total,0)+coalesce(q.tax_total,0),2)=q.total
$$;
REVOKE ALL ON FUNCTION public.sales_contract_author_quote(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.sales_contract_author_quote(uuid,uuid) TO authenticated;
COMMIT;