BEGIN;
SET LOCAL lock_timeout='5s';
-- The public catalog may disclose a boolean requirement, never a private
-- contract ID or the signer's identity. Require a signed, exact order schedule.
CREATE FUNCTION sales_contract_private.guard_catalog() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF coalesce(NEW.metadata->'contract_required','false'::jsonb) IS DISTINCT FROM
    (CASE WHEN TG_OP='INSERT' THEN 'false'::jsonb ELSE coalesce(OLD.metadata->'contract_required','false'::jsonb) END) THEN
    IF public.sales_contract_access(NEW.site_id) IS NOT TRUE OR
       jsonb_typeof(coalesce(NEW.metadata->'contract_required','false'::jsonb))<>'boolean' THEN RAISE insufficient_privilege; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_catalog_rule BEFORE INSERT OR UPDATE OF metadata ON public.catalog_items
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.guard_catalog();

CREATE FUNCTION public.contract_cart_allowed(p_site uuid,p_lead uuid,p_lines jsonb,p_amount numeric,p_currency text,p_location uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE buyer uuid; requested jsonb;
BEGIN
  IF auth.uid() IS NULL OR auth.role()<>'authenticated' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
    OR p_lead IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100
    OR octet_length(p_lines::text)>30000 THEN RETURN false; END IF;
  SELECT l.buyer_user_id INTO buyer FROM public.leads l JOIN public.sites s ON s.id=l.site_id AND s.archived_at IS NULL
    WHERE l.id=p_lead AND l.site_id=p_site;
  IF NOT FOUND OR (buyer IS DISTINCT FROM auth.uid() AND public.user_can(p_site,'insert') IS NOT TRUE) THEN RETURN false; END IF;
  SELECT jsonb_agg(jsonb_build_array((x->>'item')::uuid,(x->>'quantity')::numeric,(x->>'price')::numeric)
    ORDER BY (x->>'item')::uuid,(x->>'quantity')::numeric,(x->>'price')::numeric) INTO requested FROM jsonb_array_elements(p_lines) x;
  RETURN EXISTS(SELECT FROM public.sales_contracts c JOIN sales_contract_private.envelopes e ON c.id=e.contract_id AND c.revision=e.revision
    JOIN public.quotations q ON q.id=c.quotation_id AND q.site_id=c.site_id AND q.lead_id=c.lead_id AND q.purpose='sales'
    WHERE c.site_id=p_site AND c.lead_id=p_lead AND q.location_id IS NOT DISTINCT FROM p_location AND e.state='signed' AND e.final_pdf IS NOT NULL
      AND e.plan->>'mode'='none' AND c.terms->>'currency'=p_currency AND (c.terms->>'amount')::numeric=p_amount
      AND requested=(SELECT jsonb_agg(jsonb_build_array((x->>'item')::uuid,(x->>'quantity')::numeric,(x->>'price')::numeric)
        ORDER BY (x->>'item')::uuid,(x->>'quantity')::numeric,(x->>'price')::numeric) FROM jsonb_array_elements(c.terms->'lines') x)
      AND EXISTS(SELECT FROM sales_contract_private.parties p JOIN public.leads l ON l.id=c.lead_id
        WHERE p.envelope=e.id AND p.role='signer' AND p.accepted_at IS NOT NULL AND lower(l.email)=p.email));
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.guard_catalog(),public.contract_cart_allowed(uuid,uuid,jsonb,numeric,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.contract_cart_allowed(uuid,uuid,jsonb,numeric,text,uuid) TO authenticated;
COMMIT;