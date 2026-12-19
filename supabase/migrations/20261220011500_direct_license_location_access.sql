BEGIN;
SET LOCAL lock_timeout = '5s';

-- Target eligibility is unchanged. A temporary access seat alone does not
-- authorize a license mutation. Both callers below also check global scope.
CREATE FUNCTION public.direct_license_manages_target(p_site uuid, p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM public.sites s WHERE s.id = p_site AND s.archived_at IS NULL
      AND (s.user_id = p_actor OR EXISTS (
        SELECT FROM public.site_members m WHERE m.site_id = s.id AND m.user_id = p_actor
          AND m.status = 'active' AND public.site_member_has_effective_license(m.id)
          AND (m.role IN ('owner','admin') OR EXISTS (
            SELECT FROM public.site_ownership o WHERE o.site_id = s.id AND o.user_id = p_actor
          ))
      ))
  );
$$;
REVOKE ALL ON FUNCTION public.direct_license_manages_target(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The service RPCs have a verified actor argument, not a purchaser JWT. Mirror
-- current_user_has_location_restrictions() and its current_user_site_role()
-- exemption at the site of EACH exclusion. A retained exclusion still counts
-- after archival, loss of the access seat or membership deactivation.
CREATE OR REPLACE FUNCTION public.direct_license_manager(p_site uuid, p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = off AS $$
  WITH restricted_sites AS (
    SELECT DISTINCT m.site_id FROM public.site_members m
    JOIN public.site_member_location_restrictions r ON r.site_id = m.site_id AND r.site_member_id = m.id
    WHERE m.user_id = p_actor
  )
  SELECT public.direct_license_manages_target(p_site, p_actor) AND NOT EXISTS (
    SELECT FROM restricted_sites r
    LEFT JOIN public.sites s ON s.id = r.site_id AND s.archived_at IS NULL
    LEFT JOIN LATERAL (
      SELECT m.role FROM public.site_members m WHERE m.site_id = s.id AND m.user_id = p_actor
        AND m.status = 'active' AND public.site_member_has_access_seat(m.id) LIMIT 1
    ) member ON true
    WHERE CASE
      WHEN s.user_id = p_actor THEN false
      WHEN member.role IS NULL THEN true
      WHEN member.role IN ('owner','admin') THEN false
      ELSE NOT EXISTS (SELECT FROM public.site_ownership o WHERE o.site_id = s.id AND o.user_id = p_actor)
    END
  );
$$;
REVOKE ALL ON FUNCTION public.direct_license_manager(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A user-scoped picker can ask the canonical predicate directly, once per
-- query rather than once per candidate site. Do not gate account inventory.
CREATE OR REPLACE FUNCTION public.list_my_direct_license_sites() RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = off AS $$
  WITH actors_sites AS (
    SELECT s.id FROM public.sites s WHERE s.user_id = auth.uid()
    UNION SELECT m.site_id FROM public.site_members m WHERE m.user_id = auth.uid() AND m.status = 'active'
  ) SELECT s.id, s.name::text FROM actors_sites a JOIN public.sites s ON s.id = a.id
    WHERE (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.direct_license_actor_email(auth.uid()) IS NOT NULL
      AND public.direct_license_manages_target(s.id, auth.uid())
    ORDER BY s.name, s.id;
$$;
REVOKE ALL ON FUNCTION public.list_my_direct_license_sites() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_my_direct_license_sites() TO authenticated;
COMMIT;
