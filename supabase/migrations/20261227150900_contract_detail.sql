BEGIN;
SET LOCAL lock_timeout='5s';

-- Existing execution sheets were always A4. Never regenerate frozen PDFs.
ALTER TABLE public.sales_contracts ADD COLUMN paper_size text NOT NULL DEFAULT 'A4'
  CHECK (paper_size IN ('A4','Letter','Legal'));
ALTER TABLE public.sales_contract_library ADD COLUMN paper_size text NOT NULL DEFAULT 'A4'
  CHECK (paper_size IN ('A4','Letter','Legal') AND (kind='template' OR paper_size='A4'));
GRANT INSERT(paper_size), UPDATE(paper_size) ON public.sales_contracts, public.sales_contract_library TO authenticated;

CREATE FUNCTION sales_contract_private.contract_paper() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    SELECT paper_size INTO STRICT NEW.paper_size FROM public.sales_contracts
      WHERE site_id=NEW.site_id AND id=NEW.predecessor;
  ELSIF NEW.paper_size<>OLD.paper_size AND (OLD.status<>'draft' OR NEW.status<>'draft') THEN
    RAISE invalid_parameter_value;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.contract_paper() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER inherit_contract_paper BEFORE INSERT ON public.sales_contracts FOR EACH ROW
  WHEN (NEW.predecessor IS NOT NULL) EXECUTE FUNCTION sales_contract_private.contract_paper();
CREATE TRIGGER protect_template_paper BEFORE UPDATE OF paper_size ON public.sales_contract_library
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.contract_paper();

-- No client-supplied mailbox or party identifiers. Keep CRM and procurement
-- reads under the caller's RLS, separate from the privileged signing lookup.
CREATE FUNCTION public.contract_recipient_directory(p_key text,p_site uuid,p_id uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  c public.sales_contracts; envelope jsonb; scope jsonb; leads jsonb; suppliers jsonb:='[]'; mailboxes text[];
BEGIN
  IF public.sales_contract_access(p_site) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE site_id=p_site AND id=p_id AND revision=p_revision;
  scope:=public.read_workspace_screen_scope(p_site);
  IF c.status='review' AND public.contract_progress(p_site,p_id,p_revision) IS NOT NULL THEN
    envelope:=public.contract_management(p_key,p_site,p_id,p_revision,'status');
  END IF;
  SELECT array_agg(lower(btrim(p->>'email'))) INTO mailboxes FROM jsonb_array_elements(envelope->'parties') p;
  SELECT jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'email',l.email,'personal_email',l.personal_email,
    'phone',l.phone,'position',l.position,'status',l.status,'company',
    CASE WHEN co.id IS NOT NULL THEN jsonb_build_object('id',co.id,'name',co.name) END) ORDER BY l.name,l.id)
    INTO leads FROM public.leads l LEFT JOIN public.companies co ON co.id=l.company_id
    WHERE l.site_id=p_site AND (l.id=c.lead_id OR lower(btrim(l.email))=ANY(mailboxes)
      OR lower(btrim(l.personal_email))=ANY(mailboxes));
  IF mailboxes IS NOT NULL AND NOT (scope->'blocked_screens' ? 'suppliers') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'status',s.status,'contact',sc.name,
      'email',sc.email,'phone',sc.phone,'role',sc.role,'primary',sc.is_primary,'company',
      CASE WHEN co.id IS NOT NULL THEN jsonb_build_object('id',co.id,'name',co.name) END) ORDER BY s.name,sc.id),'[]')
      INTO suppliers FROM public.supplier_contacts sc JOIN public.suppliers s ON s.site_id=sc.site_id AND s.id=sc.supplier_id
      LEFT JOIN public.companies co ON co.id=s.company_id
      WHERE sc.site_id=p_site AND lower(btrim(sc.email))=ANY(mailboxes);
  END IF;
  RETURN jsonb_build_object('envelope',envelope,'leads',coalesce(leads,'[]'),'suppliers',suppliers);
END $$;
REVOKE ALL ON FUNCTION public.contract_recipient_directory(text,uuid,uuid,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_recipient_directory(text,uuid,uuid,integer) TO authenticated;
COMMIT;