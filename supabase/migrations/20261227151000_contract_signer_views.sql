BEGIN;
SET LOCAL lock_timeout='5s';

-- Match only actual recipients on the authorized revision. Never accept an
-- arbitrary email or expose account IDs, invitations or personnel files.
CREATE FUNCTION sales_contract_private.recipient_employees(p_key text,p_site uuid,p_id uuid,p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF public.sales_contract_access(p_site) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR
    (public.read_workspace_screen_scope(p_site)->'blocked_screens' ? 'organizationChart') IS NOT FALSE THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(public.attendance_employee_profile(p_site,a.id) ||
      jsonb_build_object('position',p.position) ORDER BY p.position,a.id),'[]'::jsonb)
    FROM public.sales_contracts c
    JOIN sales_contract_private.envelopes e ON e.site_id=c.site_id AND e.contract_id=c.id AND e.revision=c.revision
    JOIN sales_contract_private.parties p ON p.envelope=e.id
    JOIN public.attendance_employees a ON a.site_id=c.site_id AND (a.employment_active OR a.enrollment_state='deactivated')
    LEFT JOIN auth.users u ON u.id=a.user_id AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND NOT u.is_anonymous
    LEFT JOIN attendance_private.invites i ON a.user_id IS NULL AND i.site_id=a.site_id AND i.employee_id=a.id
    WHERE c.site_id=p_site AND c.id=p_id AND c.revision=p_revision AND c.status='review'
      AND sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id) IS TRUE
      AND lower(btrim(coalesce(u.email,i.email)))=lower(btrim(p.email)));
END $$;

-- Preserve invoker RLS for lead, company and supplier reads.
CREATE FUNCTION public.contract_recipient_profiles(p_key text,p_site uuid,p_id uuid,p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE directory jsonb;
BEGIN
  directory:=public.contract_recipient_directory(p_key,p_site,p_id,p_revision);
  RETURN directory || jsonb_build_object('employees',CASE WHEN directory->>'envelope' IS NOT NULL
    THEN sales_contract_private.recipient_employees(p_key,p_site,p_id,p_revision) ELSE '[]'::jsonb END);
END $$;

-- Server-side PDF rendering only. Keep all other answers out of the result.
CREATE FUNCTION public.contract_signature_preview(p_key text,p_site uuid,p_id uuid,p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE envelope_status jsonb;
BEGIN
  envelope_status:=public.contract_management(p_key,p_site,p_id,p_revision,'status');
  IF envelope_status IS NULL OR envelope_status->>'state' NOT IN ('waiting','signed') OR (envelope_status->>'final')::boolean THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('digest',e.digest,'document',encode(e.document,'base64'),
    'parties',(SELECT jsonb_agg(jsonb_build_object('position',p.position,'name',p.name,'role',p.role,
      'at',p.accepted_at,'fields',s.fields,'answers',s.signatures) ORDER BY p.position)
      FROM sales_contract_private.parties p CROSS JOIN LATERAL (
        SELECT jsonb_agg(f.field ORDER BY f.n) fields,
          jsonb_agg(p.answers->(f.n::int-1) ORDER BY f.n) signatures
        FROM jsonb_array_elements(p.fields) WITH ORDINALITY f(field,n) WHERE f.field->>'type'='signature'
      ) s WHERE p.envelope=e.id AND p.role='signer' AND p.accepted_at IS NOT NULL AND s.fields IS NOT NULL))
    FROM sales_contract_private.envelopes e JOIN public.sales_contracts c ON c.id=e.contract_id AND c.site_id=e.site_id
    WHERE e.id=(envelope_status->>'id')::uuid AND e.site_id=p_site AND c.id=p_id AND c.revision=p_revision AND e.revision=p_revision);
END $$;

REVOKE ALL ON FUNCTION sales_contract_private.recipient_employees(text,uuid,uuid,int),
  public.contract_recipient_profiles(text,uuid,uuid,int),public.contract_signature_preview(text,uuid,uuid,int)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION sales_contract_private.recipient_employees(text,uuid,uuid,int),
  public.contract_recipient_profiles(text,uuid,uuid,int),public.contract_signature_preview(text,uuid,uuid,int) TO authenticated;
COMMIT;