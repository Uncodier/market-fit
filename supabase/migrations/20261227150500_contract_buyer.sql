BEGIN;
SET LOCAL lock_timeout='5s';
-- A portal account must be the CRM buyer AND control a designated signer's
-- verified mailbox. A matching address alone is not a workspace grant.
CREATE FUNCTION public.contract_buyer_copies(p_id uuid DEFAULT NULL,p_offset int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; mailbox text;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN RAISE insufficient_privilege; END IF;
  SELECT lower(email) INTO STRICT mailbox FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL
    AND is_anonymous IS FALSE AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now());
  WITH visible AS (
    SELECT e.id,e.title,e.completed_at,e.revision,CASE WHEN p_id IS NOT NULL THEN encode(e.final_pdf,'base64') END AS pdf
      FROM sales_contract_private.envelopes e JOIN public.sales_contracts c ON c.id=e.contract_id AND c.site_id=e.site_id
      JOIN public.sites s ON s.id=e.site_id AND s.archived_at IS NULL
      JOIN public.leads l ON l.id=c.lead_id AND l.site_id=e.site_id AND l.buyer_user_id=auth.uid()
      JOIN sales_contract_private.parties p ON p.envelope=e.id AND p.role='signer' AND p.accepted_at IS NOT NULL AND p.email=mailbox
      WHERE e.state='signed' AND e.final_pdf IS NOT NULL AND (p_id IS NULL OR e.id=p_id)
      ORDER BY e.completed_at DESC,e.id LIMIT 21 OFFSET p_offset
  ) SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY completed_at DESC,id),'[]') INTO result FROM visible v;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.contract_buyer_copies(uuid,int) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_buyer_copies(uuid,int) TO authenticated;
COMMIT;