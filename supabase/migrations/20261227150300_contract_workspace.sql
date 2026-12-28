BEGIN;
SET LOCAL lock_timeout='5s';
-- The review revision stays immutable. Derive signing state instead of allowing
-- callers to mark contracts signed by updating a status column.
CREATE FUNCTION public.contract_progress(p_site uuid,p_id uuid,p_revision int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e sales_contract_private.envelopes; c public.sales_contracts;
BEGIN
  IF public.sales_contract_access(p_site) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE site_id=p_site AND id=p_id;
  IF sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO e FROM sales_contract_private.envelopes WHERE contract_id=p_id AND revision=p_revision;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('state',CASE WHEN e.state IN ('sent','waiting') AND e.expires<=now() THEN 'expired' ELSE e.state END,
    'activation',e.activation,'required',count(*),'signed',count(accepted_at),'expires',e.expires,'final',e.final_pdf IS NOT NULL)
    FROM sales_contract_private.parties WHERE envelope=e.id AND role='signer');
END $$;
REVOKE ALL ON FUNCTION public.contract_progress(uuid,uuid,int) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_progress(uuid,uuid,int) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_sales_contracts(p_site uuid,p_query text,p_status text,p_sort text,p_page int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.sales_contract_access(p_site) THEN RAISE insufficient_privilege; END IF;
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 10000 OR length(p_query)>120 OR p_query IS NULL
    OR p_status IS NULL OR p_status NOT IN ('all','draft','review','waiting','signed','expired','closed') OR p_sort IS NULL OR p_sort NOT IN ('newest','oldest','updated_at')
    THEN RAISE invalid_parameter_value; END IF;
  WITH candidates AS MATERIALIZED (
    SELECT c.id,c.status,c.created_at,c.updated_at,coalesce(l.name,'Unnamed customer') AS customer,
      CASE WHEN c.status='review' THEN public.contract_progress(p_site,c.id,c.revision) END progress
    FROM public.sales_contracts c JOIN public.leads l ON l.id=c.lead_id AND l.site_id=c.site_id
    WHERE c.site_id=p_site AND strpos(lower(c.title||' '||coalesce(l.name,'')||' '||c.id::text),lower(p_query))>0
  ), matches AS MATERIALIZED (
    SELECT *,CASE WHEN progress->>'state' IN ('sent','waiting') THEN 'waiting'
      WHEN progress->>'state' IN ('voided','changes','declined') THEN 'closed' ELSE coalesce(progress->>'state',status) END queue
    FROM candidates
  ), page AS (
    SELECT * FROM matches WHERE p_status='all' OR queue=p_status ORDER BY CASE WHEN p_sort='oldest' THEN created_at END,
      CASE WHEN p_sort='updated_at' THEN updated_at ELSE created_at END DESC,id LIMIT 25 OFFSET (p_page-1)*25
  ), rows AS (
    SELECT p.id,p.created_at,p.updated_at,p.customer,p.progress,p.queue status,c.title,c.revision,c.renewal,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id,
      CASE WHEN c.terms IS NOT NULL THEN jsonb_build_object('amount',c.terms->'amount','currency',c.terms->'currency') END terms
    FROM page p JOIN public.sales_contracts c ON c.id=p.id
  ) SELECT jsonb_build_object('count',(SELECT count(*) FROM matches WHERE p_status='all' OR queue=p_status),'rows',coalesce(jsonb_agg(to_jsonb(r) ORDER BY
      CASE WHEN p_sort='oldest' THEN r.created_at END,CASE WHEN p_sort='updated_at' THEN r.updated_at ELSE r.created_at END DESC,r.id),'[]'))
    INTO result FROM rows r;
  RETURN result;
END $$;
COMMIT;