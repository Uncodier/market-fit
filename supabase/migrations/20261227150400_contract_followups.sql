BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.sales_contracts ADD COLUMN predecessor uuid, ADD COLUMN relation text,
  ADD FOREIGN KEY(site_id,predecessor) REFERENCES public.sales_contracts(site_id,id),
  ADD CHECK ((predecessor IS NULL)=(relation IS NULL) AND relation IN ('duplicate','renewal','amendment'));
CREATE INDEX contract_predecessor ON public.sales_contracts(site_id,predecessor) WHERE predecessor IS NOT NULL;

CREATE FUNCTION public.contract_followup(p_site uuid,p_id uuid,p_revision int,p_kind text,p_plan uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.sales_contracts; e sales_contract_private.envelopes; created uuid;
BEGIN
  IF public.sales_contract_access(p_site) IS NOT TRUE OR public.user_can(p_site,'insert') IS NOT TRUE OR
    p_kind IS NULL OR p_kind NOT IN ('duplicate','renewal','amendment') THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE id=p_id AND site_id=p_site AND revision=p_revision FOR SHARE;
  IF sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  IF p_kind<>'duplicate' THEN
    SELECT * INTO STRICT e FROM sales_contract_private.envelopes WHERE contract_id=p_id AND revision=p_revision AND state='signed';
  END IF;
  IF p_plan IS NOT NULL AND (p_kind<>'renewal' OR (p_plan IS DISTINCT FROM c.subscription_id AND
    NOT EXISTS(SELECT FROM sales_contract_private.effects WHERE envelope=e.id AND subscription_id=p_plan))) THEN RAISE insufficient_privilege; END IF;
  INSERT INTO public.sales_contracts(site_id,title,body,status,lead_id,predecessor,relation,subscription_id)
    VALUES(p_site,left(initcap(p_kind)||' · '||c.title,160),CASE WHEN p_kind='amendment' THEN
      'Amendment to agreement '||c.id||', revision '||c.revision||E'\nEffective date: {{date}}\nChanges: {{changes}}' ELSE c.body END,
      'draft',c.lead_id,c.id,p_kind,p_plan) RETURNING id INTO created;
  RETURN created;
END $$;
REVOKE ALL ON FUNCTION public.contract_followup(uuid,uuid,int,text,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_followup(uuid,uuid,int,text,uuid) TO authenticated;
COMMIT;