BEGIN;
SET LOCAL lock_timeout = '5s';

-- The same classifier serves dry runs and confirmations. Existing people are never updated.
CREATE FUNCTION public.attendance_hr_roster(p_site_id uuid, p_rows jsonb, p_confirm boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  r jsonb; mailbox text; person text; branch uuid; outcome text; invited uuid;
  matched uuid[]; e public.attendance_employees; results jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.attendance_is_admin(p_site_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_confirm THEN PERFORM attendance_private.lock_site(p_site_id,true); END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 50
    OR pg_column_size(p_rows)>128000 THEN RAISE EXCEPTION 'Invalid roster'; END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r - ARRAY['name','email','branch'] <> '{}'::jsonb
      OR jsonb_typeof(r->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(r->'email') NOT IN ('string','null')
      OR jsonb_typeof(r->'branch') NOT IN ('string','null') THEN RAISE EXCEPTION 'Invalid roster row'; END IF;
    person:=btrim(r->>'name'); mailbox:=nullif(lower(btrim(r->>'email')),''); branch:=(r->>'branch')::uuid;
    IF length(person) NOT BETWEEN 1 AND 160 OR length(mailbox)>254 OR mailbox !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      THEN RAISE EXCEPTION 'Invalid roster fields'; END IF;
    SELECT i.employee_id INTO invited FROM attendance_private.invites i WHERE i.site_id=p_site_id AND i.email=mailbox;
    -- Never reveal whether an unrelated auth account exists. Only this site's own profiles are candidates.
    SELECT array_agg(a.id) INTO matched FROM public.attendance_employees a JOIN auth.users u ON u.id=a.user_id
      WHERE a.site_id=p_site_id AND lower(u.email)=mailbox;
    IF mailbox IS NULL THEN outcome:='missing_email';
    ELSIF branch IS NOT NULL AND NOT EXISTS (SELECT FROM public.locations WHERE site_id=p_site_id AND id=branch AND is_active) THEN outcome:='invalid_branch';
    ELSIF (SELECT count(*) FROM jsonb_array_elements(p_rows) x WHERE lower(btrim(x->>'email'))=mailbox OR lower(btrim(x->>'name'))=lower(person))>1
      OR cardinality(matched)>1 OR (invited IS NOT NULL AND matched[1] IS NOT NULL AND invited<>matched[1]) THEN outcome:='conflict';
    ELSIF coalesce(invited,matched[1]) IS NOT NULL THEN
      SELECT * INTO STRICT e FROM public.attendance_employees WHERE site_id=p_site_id AND id=coalesce(invited,matched[1]);
      outcome:=CASE WHEN NOT e.employment_active AND e.enrollment_state='pending' THEN 'pending'
        WHEN e.employment_active AND e.display_name=person AND e.location_id IS NOT DISTINCT FROM branch THEN 'existing'
        ELSE 'conflict' END;
    ELSIF EXISTS(SELECT FROM public.attendance_employees WHERE site_id=p_site_id AND lower(display_name)=lower(person)) THEN
      -- Name collisions are review hints, never identity evidence.
      outcome:='conflict';
    ELSE
      outcome:='new';
      IF p_confirm THEN
        INSERT INTO public.attendance_employees(site_id,display_name,employment_active,location_id,pending_reason)
          VALUES(p_site_id,person,true,branch,'unclaimed') RETURNING * INTO e;
        INSERT INTO attendance_private.invites(site_id,email,employee_id,auto_enroll) VALUES(p_site_id,mailbox,e.id,false);
        IF branch IS NOT NULL THEN INSERT INTO public.attendance_employee_locations(site_id,employee_id,location_id) VALUES(p_site_id,e.id,branch); END IF;
        PERFORM attendance_private.event(e,'HR-only roster import'); outcome:='created';
      END IF;
    END IF;
    results:=results || jsonb_build_array(outcome);
  END LOOP;
  RETURN results;
END $$;
REVOKE ALL ON FUNCTION public.attendance_hr_roster(uuid,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_hr_roster(uuid,jsonb,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
