BEGIN;
SET LOCAL lock_timeout='5s';

-- Resolve one visible submission by candidate identity, independent of list
-- pagination. Never substitute a different submission for a stale deep link.
CREATE FUNCTION public.recruitment_candidate_detail(p_site uuid,p_candidate uuid,p_application uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g recruitment_private.access:=recruitment_private.permission(p_site);
  selected uuid; submissions jsonb; result jsonb; item jsonb;
BEGIN
  IF g.role NOT IN ('owner','recruiter') OR EXISTS (
    SELECT FROM public.site_members m WHERE m.site_id=p_site AND m.user_id=auth.uid() AND m.status='active'
      AND m.blocked_screens && ARRAY['recruitment','hrCandidates']::text[]
  ) THEN RAISE insufficient_privilege; END IF;

  SELECT jsonb_agg(jsonb_build_object('id',a.id,'job',a.job,'stage',a.stage,'created',a.created)
    ORDER BY a.created DESC,a.id DESC) INTO submissions
    FROM recruitment_private.inbox a JOIN recruitment_private.candidates c ON c.site_id=a.site_id AND c.id=a.candidate
    WHERE a.site_id=p_site AND a.candidate=p_candidate AND c.erased_at IS NULL
      AND recruitment_private.visible(g,a.job,a.id);
  selected:=coalesce(p_application,(submissions->0->>'id')::uuid);
  IF selected IS NULL OR NOT EXISTS(SELECT FROM jsonb_array_elements(submissions) s WHERE s->>'id'=selected::text)
    THEN RAISE insufficient_privilege; END IF;

  -- Share the workspace's role-filtered projection for interview, offer and
  -- employee fields. A text-search hit alone is never proof of identity.
  result:=public.recruitment_workspace(p_site,1,selected::text,'Overview');
  SELECT r INTO STRICT item FROM jsonb_array_elements(result->'rows') r
    WHERE r->>'id'=selected::text AND r->>'candidate'=p_candidate::text AND r->>'erased'='false';
  RETURN result || jsonb_build_object('total',1,'rows',jsonb_build_array(item),'submissions',submissions);
END $$;
REVOKE ALL ON FUNCTION public.recruitment_candidate_detail(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_candidate_detail(uuid,uuid,uuid) TO authenticated;
COMMIT;