BEGIN;
SET LOCAL lock_timeout='5s';

-- Owner's private workspace only. This projection never enters an Ask tool.
CREATE FUNCTION public.recruitment_pending_review(p_site uuid,p_pending text,p_opening text,p_search text,p_page integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE blocked jsonb; result jsonb;
BEGIN
  PERFORM recruitment_private.authorize(p_site);
  blocked:=public.read_workspace_screen_scope(p_site)->'blocked_screens';
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
    OR public.site_user_has_effective_access(p_site,auth.uid()) IS NOT TRUE
    OR public.current_user_has_site_location_restrictions(p_site) IS NOT FALSE
    OR jsonb_typeof(blocked) IS DISTINCT FROM 'array' OR blocked ?| ARRAY['recruitment','hrOffers']
    OR (p_pending='contract' AND blocked ? 'contracts') THEN RAISE insufficient_privilege; END IF;
  IF p_pending IS NULL OR p_pending NOT IN ('hire','contract') OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 100000
    OR p_search IS NULL OR length(p_search)>100 OR p_opening !~ '^[a-z0-9][a-z0-9-]{1,62}$'
    THEN RAISE invalid_parameter_value; END IF;

  WITH matches AS MATERIALIZED (
    SELECT a.id,a.version,c.name,j.title,j.slug,o.starts
    FROM recruitment_private.applications a
    JOIN recruitment_private.candidates c ON (c.site_id,c.id)=(a.site_id,a.candidate)
    JOIN recruitment_private.openings j ON (j.site_id,j.id)=(a.site_id,a.job)
    JOIN recruitment_private.offers o ON (o.site_id,o.application)=(a.site_id,a.id) AND o.state='Accepted'
    LEFT JOIN recruitment_private.hires h ON (h.site_id,h.application)=(a.site_id,a.id)
    WHERE a.site_id=p_site AND c.erased_at IS NULL AND (p_opening IS NULL OR j.slug=p_opening)
      AND strpos(lower(c.name),lower(trim(p_search)))>0
      AND CASE WHEN p_pending='hire' THEN a.stage='Offer' AND h.application IS NULL
        ELSE a.stage='Hired' AND h.offer=o.id AND h.contract IS NULL END
  ), page AS (SELECT * FROM matches ORDER BY starts,id LIMIT 25 OFFSET (p_page-1)*25)
  SELECT jsonb_build_object('total',(SELECT count(*) FROM matches),
    'rows',coalesce(jsonb_agg(to_jsonb(page) ORDER BY starts,id),'[]')) INTO result FROM page;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.recruitment_pending_review(uuid,text,text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_pending_review(uuid,text,text,text,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;