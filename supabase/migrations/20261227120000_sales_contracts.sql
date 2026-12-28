BEGIN;
SET LOCAL lock_timeout='5s';

-- Internal preparation only. There is deliberately no client-writable signing,
-- evidence, payment or activation state. No service role is needed.
CREATE SCHEMA sales_contract_private;
REVOKE ALL ON SCHEMA sales_contract_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA sales_contract_private TO authenticated;

CREATE FUNCTION public.sales_contract_access(p_site uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT coalesce(auth.uid() IS NOT NULL AND auth.role()='authenticated'
    AND auth.jwt()->>'is_anonymous'='false' AND scope->>'actor_id'=auth.uid()::text
    AND scope->>'site_id'=p_site::text AND scope->>'role' IN ('owner','admin')
    AND scope->'location_restricted'='false'::jsonb
    AND NOT public.current_user_has_site_location_restrictions(p_site)
    AND NOT (scope->'blocked_screens' ?| ARRAY['salesContracts','leads','deals','quotations','catalog','sales','subscriptions'])
    AND NOT EXISTS (SELECT FROM public.site_members m WHERE m.site_id=p_site AND m.user_id=auth.uid()
      AND m.status='active' AND m.restrict_to_assigned_only IS TRUE)
    AND public.user_can(p_site,'select'),false)
  FROM public.read_workspace_screen_scope(p_site) scope
$$;
REVOKE ALL ON FUNCTION public.sales_contract_access(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.sales_contract_access(uuid) TO authenticated;

CREATE TABLE public.sales_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  author uuid NOT NULL DEFAULT auth.uid(),
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  expected_revision integer CHECK (expected_revision IS NULL),
  status text NOT NULL CHECK (status IN ('draft','review')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  body text NOT NULL CHECK (length(body)<=30000),
  recipients text[] NOT NULL DEFAULT '{}',
  renewal date CHECK (renewal BETWEEN date '1900-01-01' AND date '9999-12-31'),
  lead_id uuid NOT NULL REFERENCES public.leads(id),
  deal_id uuid REFERENCES public.deals(id),
  quotation_id uuid REFERENCES public.quotations(id),
  subscription_id uuid REFERENCES public.subscriptions(id),
  terms jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(site_id,id),
  CHECK (num_nonnulls(quotation_id,subscription_id)<=1)
);
CREATE INDEX sales_contracts_activity ON public.sales_contracts(site_id,updated_at DESC,id);
CREATE INDEX sales_contracts_renewal ON public.sales_contracts(site_id,renewal,id) WHERE renewal IS NOT NULL;
CREATE INDEX sales_contracts_lead ON public.sales_contracts(lead_id);
CREATE INDEX sales_contracts_deal ON public.sales_contracts(deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX sales_contracts_quote ON public.sales_contracts(quotation_id) WHERE quotation_id IS NOT NULL;
CREATE INDEX sales_contracts_subscription ON public.sales_contracts(subscription_id) WHERE subscription_id IS NOT NULL;

CREATE TABLE public.sales_contract_versions (
  site_id uuid NOT NULL, contract_id uuid NOT NULL, revision integer NOT NULL,
  actor uuid NOT NULL, created_at timestamptz NOT NULL, snapshot jsonb NOT NULL,
  PRIMARY KEY(site_id,contract_id,revision),
  FOREIGN KEY(site_id,contract_id) REFERENCES public.sales_contracts(site_id,id)
);
ALTER TABLE public.sales_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_contract_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_contracts,public.sales_contract_versions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.sales_contracts,public.sales_contract_versions TO authenticated;
GRANT INSERT(site_id,title,body,recipients,status,renewal,lead_id,deal_id,quotation_id,subscription_id),
  UPDATE(title,body,recipients,status,renewal,expected_revision) ON public.sales_contracts TO authenticated;

-- Recheck source visibility on every read, including immutable historical copies.
CREATE FUNCTION sales_contract_private.visible(s uuid,l uuid,d uuid,q uuid,b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT public.sales_contract_access(s)
    AND EXISTS (SELECT FROM public.leads WHERE id=l AND site_id=s)
    AND (d IS NULL OR EXISTS (SELECT FROM public.deals WHERE id=d AND site_id=s))
    AND (q IS NOT NULL OR d IS NULL OR EXISTS (SELECT FROM public.deal_leads WHERE deal_id=d AND lead_id=l))
    AND (q IS NULL OR EXISTS (SELECT FROM public.quotations WHERE id=q AND site_id=s
      AND purpose='sales' AND lead_id=l AND deal_id IS NOT DISTINCT FROM d))
    AND (b IS NULL OR EXISTS (SELECT FROM public.subscriptions WHERE id=b AND site_id=s AND lead_id=l))
$$;
REVOKE ALL ON FUNCTION sales_contract_private.visible(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION sales_contract_private.visible(uuid,uuid,uuid,uuid,uuid) TO authenticated;
CREATE POLICY contracts_read ON public.sales_contracts FOR SELECT TO authenticated
  USING (sales_contract_private.visible(site_id,lead_id,deal_id,quotation_id,subscription_id));
CREATE POLICY contracts_create ON public.sales_contracts FOR INSERT TO authenticated
  WITH CHECK (author=auth.uid() AND public.user_can(site_id,'insert') AND
    sales_contract_private.visible(site_id,lead_id,deal_id,quotation_id,subscription_id));
CREATE POLICY contracts_edit ON public.sales_contracts FOR UPDATE TO authenticated
  USING (public.user_can(site_id,'update') AND sales_contract_private.visible(site_id,lead_id,deal_id,quotation_id,subscription_id))
  WITH CHECK (public.user_can(site_id,'update') AND sales_contract_private.visible(site_id,lead_id,deal_id,quotation_id,subscription_id));
CREATE POLICY versions_read ON public.sales_contract_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT FROM public.sales_contracts c WHERE c.site_id=sales_contract_versions.site_id AND c.id=contract_id));

CREATE FUNCTION sales_contract_private.prepare() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE source record; lines jsonb; line_total numeric;
BEGIN
  IF sales_contract_private.visible(NEW.site_id,NEW.lead_id,NEW.deal_id,NEW.quotation_id,NEW.subscription_id) IS NOT TRUE THEN
    RAISE insufficient_privilege;
  END IF;
  IF cardinality(NEW.recipients)>12 OR array_ndims(NEW.recipients)>1 OR EXISTS (
    SELECT FROM unnest(NEW.recipients) n WHERE n IS NULL OR length(btrim(n)) NOT BETWEEN 1 AND 120
  ) OR (NEW.status='review' AND (cardinality(NEW.recipients)=0 OR NEW.body !~ '[^[:space:]]' OR NEW.body LIKE '%{{%')) THEN
    RAISE invalid_parameter_value;
  END IF;
  NEW.updated_at:=clock_timestamp();
  IF TG_OP='UPDATE' THEN
    IF NEW.expected_revision IS DISTINCT FROM OLD.revision THEN RAISE serialization_failure; END IF;
    NEW.expected_revision:=NULL;
    NEW.revision:=OLD.revision+1;
    IF OLD.status='review' AND NEW.status<>'draft' THEN RAISE invalid_parameter_value; END IF;
  ELSIF NEW.status<>'draft' THEN RAISE invalid_parameter_value;
  END IF;
  IF NEW.quotation_id IS NOT NULL THEN
    SELECT * INTO source FROM public.quotations WHERE site_id=NEW.site_id AND id=NEW.quotation_id
      AND purpose='sales' AND status='accepted' AND (valid_until IS NULL OR valid_until>now());
    IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
    SELECT jsonb_agg(jsonb_build_object('id',i.id,'item',i.catalog_item_id,'name',i.name,'quantity',i.quantity,
      'price',i.unit_price,'recurring',c.is_recurring) ORDER BY i.id),sum(i.quantity*i.unit_price)
      INTO lines,line_total FROM public.quotation_items i LEFT JOIN public.catalog_items c ON c.id=i.catalog_item_id AND c.site_id=NEW.site_id
      WHERE i.quotation_id=source.id HAVING count(*) BETWEEN 1 AND 100 AND bool_and(i.quantity IS NOT NULL AND i.quantity>0
        AND i.unit_price IS NOT NULL AND i.unit_price>=0 AND (i.catalog_item_id IS NULL OR c.id IS NOT NULL));
    IF lines IS NULL OR round(line_total,2) IS DISTINCT FROM source.subtotal OR
      round(source.subtotal-coalesce(source.discount_total,0)+coalesce(source.tax_total,0),2) IS DISTINCT FROM source.total THEN
      RAISE invalid_parameter_value;
    END IF;
    NEW.terms:=jsonb_build_object('currency',source.currency,'amount',source.total,'lines',lines,
      'discount',source.discount_total,'tax',source.tax_total);
  ELSIF NEW.subscription_id IS NOT NULL THEN
    SELECT b.amount,coalesce(b.currency,c.currency) AS currency,c.name,c.id INTO source FROM public.subscriptions b
      JOIN public.catalog_items c ON c.id=b.catalog_item_id AND c.site_id=b.site_id
      WHERE b.site_id=NEW.site_id AND b.id=NEW.subscription_id AND b.status='active';
    IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
    NEW.terms:=jsonb_build_object('currency',source.currency,'amount',source.amount,'item',source.id,'name',source.name);
  END IF;
  IF NEW.terms IS NOT NULL AND ((NEW.terms->>'currency' ~ '^[A-Z]{3}$') IS NOT TRUE OR
      jsonb_typeof(NEW.terms->'amount') IS DISTINCT FROM 'number' OR (NEW.terms->>'amount')::numeric<0) THEN
    RAISE invalid_parameter_value;
  END IF;
  IF TG_OP='UPDATE' AND NEW.terms IS DISTINCT FROM OLD.terms THEN
    RAISE EXCEPTION 'Source terms changed' USING ERRCODE='40001';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION sales_contract_private.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR TG_RELID<>'public.sales_contracts'::regclass THEN RAISE insufficient_privilege; END IF;
  INSERT INTO public.sales_contract_versions VALUES(NEW.site_id,NEW.id,NEW.revision,auth.uid(),NEW.updated_at,to_jsonb(NEW));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.prepare(),sales_contract_private.capture() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER prepare_contract BEFORE INSERT OR UPDATE ON public.sales_contracts
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.prepare();
CREATE TRIGGER capture_contract AFTER INSERT OR UPDATE ON public.sales_contracts
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.capture();

CREATE FUNCTION public.list_sales_contracts(p_site uuid,p_query text,p_status text,p_sort text,p_page int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.sales_contract_access(p_site) THEN RAISE insufficient_privilege; END IF;
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 10000 OR length(p_query)>120 OR p_query IS NULL
    OR p_status IS NULL OR p_status NOT IN ('all','draft','review') OR p_sort IS NULL OR p_sort NOT IN ('newest','oldest','updated_at')
    THEN RAISE invalid_parameter_value; END IF;
  WITH matches AS MATERIALIZED (
    SELECT c.id,c.created_at,c.updated_at,coalesce(l.name,'Unnamed customer') AS customer
    FROM public.sales_contracts c JOIN public.leads l ON l.id=c.lead_id AND l.site_id=c.site_id
    WHERE c.site_id=p_site AND (p_status='all' OR c.status=p_status)
      AND strpos(lower(c.title||' '||coalesce(l.name,'')),lower(p_query))>0
  ), page AS (
    SELECT * FROM matches ORDER BY CASE WHEN p_sort='oldest' THEN created_at END,
      CASE WHEN p_sort='updated_at' THEN updated_at ELSE created_at END DESC,id LIMIT 25 OFFSET (p_page-1)*25
  ), rows AS (
    SELECT p.*,c.title,c.revision,c.status,c.renewal,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id,
      CASE WHEN c.terms IS NOT NULL THEN jsonb_build_object('amount',c.terms->'amount','currency',c.terms->'currency') END terms
    FROM page p JOIN public.sales_contracts c ON c.id=p.id
  ) SELECT jsonb_build_object('count',(SELECT count(*) FROM matches),'rows',coalesce(jsonb_agg(to_jsonb(r) ORDER BY
      CASE WHEN p_sort='oldest' THEN r.created_at END,CASE WHEN p_sort='updated_at' THEN r.updated_at ELSE r.created_at END DESC,r.id),'[]'))
    INTO result FROM rows r;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.list_sales_contracts(uuid,text,text,text,int) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.list_sales_contracts(uuid,text,text,text,int) TO authenticated;
COMMIT;