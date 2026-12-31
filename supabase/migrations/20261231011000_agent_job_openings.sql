BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only the assigned message host resolves a workspace ID to a public portal.
-- Use the same publication boundary as the candidate-facing Jobs pages.
CREATE FUNCTION public.agent_job_openings(p_site uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('slug', p.slug, 'jobs', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('slug', j.slug, 'title', j.title, 'location', j.location)
                     ORDER BY j.created DESC, j.id)
    FROM recruitment_private.openings j
    JOIN public.locations l ON (l.site_id, l.id) = (j.site_id, j.branch)
    WHERE j.site_id = p.site_id AND j.state = 'Open' AND l.is_active
  ), '[]'::jsonb))
  FROM recruitment_private.portals p JOIN public.sites s ON s.id = p.site_id
  WHERE p.site_id = p_site AND p.published AND s.archived_at IS NULL
$$;

REVOKE ALL ON FUNCTION public.agent_job_openings(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.agent_job_openings(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;