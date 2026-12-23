BEGIN;
SET LOCAL lock_timeout = '5s';

-- One read per visible page. Never grant access to the private persons table.
CREATE FUNCTION public.finder_lead_summaries(p_site_id uuid, p_targets jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE summaries jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.user_can(p_site_id, 'select') IS NOT TRUE THEN
    RAISE EXCEPTION 'Finder access denied' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_targets) IS DISTINCT FROM 'array' OR jsonb_array_length(p_targets) NOT BETWEEN 1 AND 100
    OR octet_length(p_targets::text) > 131072 THEN
    RAISE EXCEPTION 'Invalid Finder page' USING ERRCODE = '22023';
  END IF;

  WITH targets AS MATERIALIZED (
    SELECT ordinal - 1 AS idx, nullif(t->>'place', '') AS place,
      nullif(t->>'person', '') AS person, nullif(t->>'linked', '') AS linked,
      nullif(lower(btrim(t->>'name')), '') AS person_name,
      nullif(lower(btrim(t->>'company')), '') AS company_name,
      nullif(t->>'organization', '') AS organization, nullif(t->>'domain', '') AS domain
    FROM jsonb_array_elements(p_targets) WITH ORDINALITY AS input(t, ordinal)
  ), visible AS MATERIALIZED (
    SELECT l.id, l.status, lower(btrim(l.name)) AS person_name,
      nullif(l.company->>'google_place_id', '') AS place,
      coalesce(l.metadata #>> '{finder,person,person,id}', l.metadata #>> '{finder,person,person,external_person_id}',
        l.metadata #>> '{finder,person,person,person_id}', l.metadata #>> '{finder,person,id}',
        l.metadata #>> '{finder,person,external_person_id}', l.metadata #>> '{finder,person,person_id}') AS person,
      lower(btrim(coalesce(nullif(c.name,''), l.company->>'name',
        CASE WHEN jsonb_typeof(l.company) = 'string' THEN l.company #>> '{}' END))) AS company_name,
      nullif(l.company->>'id', '') AS organization,
      substring(lower(btrim(coalesce(nullif(c.website,''), nullif(l.company->>'domain',''), l.company->>'website')))
        FROM '^(?:https?://)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?:[/:?#]|$)') AS domain
    FROM public.leads l LEFT JOIN public.companies c ON c.id = l.company_id
    WHERE l.site_id = p_site_id
  ), companies AS MATERIALIZED (
    -- Prefer stronger keys. A different branch ID or domain vetoes a name match.
    SELECT t.idx, l.id, l.status, CASE WHEN l.place IS NULL THEN 'contact' ELSE 'business' END AS kind
    FROM targets t JOIN visible l ON CASE
      WHEN t.place IS NOT NULL AND l.place IS NOT NULL THEN t.place = l.place
      WHEN t.organization IS NOT NULL AND l.organization IS NOT NULL THEN t.organization = l.organization
      WHEN t.domain IS NOT NULL AND l.domain IS NOT NULL THEN t.domain = l.domain
      ELSE t.company_name = l.company_name END
  ), matches AS (
    SELECT * FROM companies
    UNION ALL
    SELECT t.idx, l.id, l.status, 'person'
    FROM targets t JOIN visible l ON l.place IS NULL AND (
      t.linked = l.id::text OR t.person = l.person OR
      (l.person IS NULL AND t.person_name = l.person_name AND EXISTS (
        SELECT 1 FROM companies c WHERE c.idx = t.idx AND c.id = l.id)))
  ), counts AS (
    SELECT idx, kind, status, count(*) AS amount, CASE WHEN count(*) = 1 THEN min(id::text) END AS lead
    FROM matches GROUP BY idx, kind, status
  )
  SELECT coalesce(jsonb_agg(to_jsonb(counts) ORDER BY idx, kind, status), '[]'::jsonb) INTO summaries FROM counts;
  RETURN summaries;
END $$;

REVOKE ALL ON FUNCTION public.finder_lead_summaries(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finder_lead_summaries(uuid,jsonb) TO authenticated;
COMMIT;