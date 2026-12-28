BEGIN;
SET LOCAL lock_timeout='5s';
-- Preserve the original request-bound proof, action and revision checks. Only
-- enrich references after the invoker has been admitted by that exact reader.
ALTER FUNCTION public.sales_contract_assistant(uuid,uuid,uuid,text,text,jsonb) SET SCHEMA sales_contract_private;
CREATE FUNCTION public.sales_contract_assistant(p_site uuid,p_instance uuid,p_action uuid,p_proof text,p_tool text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb; refs jsonb; summary jsonb;
BEGIN
  result:=sales_contract_private.sales_contract_assistant(p_site,p_instance,p_action,p_proof,p_tool,p_input);
  IF p_tool='sales_contracts' THEN
    SELECT coalesce(jsonb_agg(x||coalesce(jsonb_build_object('signing',public.contract_progress(p_site,(x->>'id')::uuid,(x->>'revision')::int)->>'state'),'{}')),'[]')
      INTO refs FROM jsonb_array_elements(result->'rows') x;
    RETURN jsonb_set(result,'{rows}',refs);
  ELSIF p_tool='sales_contract_billing' THEN
    summary:=sales_contract_private.billing_counts(p_site,(p_input->>'id')::uuid,(p_input->>'revision')::int);
    RETURN coalesce(summary,result);
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION sales_contract_private.billing_counts(s uuid,c uuid,r int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e sales_contract_private.envelopes; result jsonb;
BEGIN
  IF public.contract_progress(s,c,r)->>'state' IS DISTINCT FROM 'signed' THEN RETURN NULL; END IF;
  SELECT * INTO STRICT e FROM sales_contract_private.envelopes WHERE site_id=s AND contract_id=c AND revision=r;
  IF e.plan->>'mode'='none' THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('linked',e.applied_at IS NOT NULL,'issued',count(*),'outstanding',count(*) FILTER (WHERE (x->>'due')::numeric>0),
    'currency',CASE WHEN count(DISTINCT x->>'currency')=1 THEN min(x->>'currency') END) INTO result
    FROM jsonb_array_elements(sales_contract_private.invoices(e,false)) x WHERE x->>'status' NOT IN ('cancelled','refunded');
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.sales_contract_assistant(uuid,uuid,uuid,text,text,jsonb),sales_contract_private.billing_counts(uuid,uuid,int)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.sales_contract_assistant(uuid,uuid,uuid,text,text,jsonb),sales_contract_private.billing_counts(uuid,uuid,int) TO authenticated;
COMMIT;