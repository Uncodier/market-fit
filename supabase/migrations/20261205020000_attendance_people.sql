BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE SCHEMA attendance_private;
REVOKE ALL ON SCHEMA attendance_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE public.attendance_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES public.sites,
  user_id uuid REFERENCES auth.users(id), display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 160),
  employment_active boolean NOT NULL DEFAULT false, enrollment_state text NOT NULL DEFAULT 'pending'
    CHECK (enrollment_state IN ('pending','active','rejected','deactivated')),
  pending_reason text CHECK (pending_reason IN ('unclaimed','review','verification','capacity')),
  capacity_domain text,
  location_id uuid, requested_location_id uuid, request_channel text CHECK (request_channel IN ('web','whatsapp')),
  employee_number text, department text, job_title text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(site_id,id), UNIQUE(site_id,user_id), UNIQUE(site_id,employee_number),
  FOREIGN KEY(site_id,location_id) REFERENCES public.locations(site_id,id),
  FOREIGN KEY(site_id,requested_location_id) REFERENCES public.locations(site_id,id),
  CHECK ((pending_reason IS NOT NULL) = (enrollment_state='pending')),
  CHECK (enrollment_state <> 'active' OR (employment_active AND user_id IS NOT NULL AND location_id IS NOT NULL))
);
CREATE INDEX attendance_directory_names ON public.attendance_employees(site_id,lower(display_name),id) WHERE employment_active;
CREATE TABLE public.attendance_employee_locations (
  site_id uuid NOT NULL, employee_id uuid NOT NULL, location_id uuid NOT NULL, PRIMARY KEY(site_id,employee_id,location_id),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY(site_id,location_id) REFERENCES public.locations(site_id,id)
);
CREATE TABLE public.attendance_enrollment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL,employee_id uuid NOT NULL,
  actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), state text NOT NULL,reason text NOT NULL,
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
CREATE INDEX attendance_events_employee_time ON public.attendance_enrollment_events(site_id,employee_id,created_at DESC);
CREATE TABLE attendance_private.invites (
  site_id uuid NOT NULL, email text NOT NULL, employee_id uuid NOT NULL UNIQUE, auto_enroll boolean NOT NULL, PRIMARY KEY(site_id,email),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
-- Proof is not an editable Settings flag. Only a trusted operator verifying DNS ownership,
-- exclusive corporate use (not a shared mailbox provider), and expiry may issue this evidence.
CREATE TABLE attendance_private.domain_proofs (
  domain text PRIMARY KEY CHECK (domain=lower(domain) AND domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  site_id uuid NOT NULL REFERENCES public.sites, verified_by text NOT NULL, evidence_reference text NOT NULL,
  valid_until timestamptz NOT NULL, UNIQUE(site_id,domain)
);
CREATE TABLE attendance_private.domain_rules (
  site_id uuid NOT NULL,domain text NOT NULL, location_id uuid NOT NULL, authorized_by uuid NOT NULL,
  PRIMARY KEY(site_id,domain,location_id), FOREIGN KEY(site_id,domain) REFERENCES attendance_private.domain_proofs(site_id,domain) ON DELETE CASCADE,
  FOREIGN KEY(site_id,location_id) REFERENCES public.locations(site_id,id)
);
CREATE TABLE attendance_private.capacity (
  site_id uuid PRIMARY KEY REFERENCES public.sites, additional integer NOT NULL CHECK(additional BETWEEN 0 AND 1000000),
  authorized_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE attendance_private.reporting_lines (
  site_id uuid NOT NULL, employee_id uuid NOT NULL, manager_id uuid, effective_date date NOT NULL,
  reason text NOT NULL,actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(site_id, employee_id, effective_date), CHECK(manager_id IS DISTINCT FROM employee_id),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY(site_id,manager_id) REFERENCES public.attendance_employees(site_id,id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA attendance_private FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.attendance_is_admin(p_site_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ SELECT auth.uid() IS NOT NULL AND coalesce(public.current_user_site_role(p_site_id) IN ('owner','admin'),false)
  AND public.current_user_has_site_location_restrictions(p_site_id) IS FALSE
  AND EXISTS(SELECT FROM public.sites WHERE id=p_site_id AND archived_at IS NULL)
  AND NOT EXISTS(SELECT FROM public.site_member_location_restrictions r JOIN public.site_members m ON m.id=r.site_member_id AND m.site_id=r.site_id
    WHERE m.site_id=p_site_id AND m.user_id=auth.uid()) $$;
CREATE FUNCTION attendance_private.lock_site(s uuid, admin_only boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF auth.uid() IS NULL OR (admin_only AND NOT public.attendance_is_admin(s)) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE serialization_failure; END IF;
  PERFORM 1 FROM public.sites WHERE id=s AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND OR (admin_only AND NOT public.attendance_is_admin(s)) THEN RAISE EXCEPTION 'Not authorized'; END IF;
END $$;
CREATE FUNCTION attendance_private.check_location(s uuid,l uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.locations WHERE site_id=s AND id=l AND is_active) THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
END $$;
CREATE FUNCTION attendance_private.event(e public.attendance_employees, why text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.attendance_enrollment_events(site_id,employee_id,actor_id,state,reason)
    VALUES(e.site_id,e.id,auth.uid(),e.enrollment_state,why);
$$;
CREATE FUNCTION attendance_private.usage(s uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  WITH limits AS (SELECT CASE (SELECT plan::text FROM public.billing WHERE site_id=s)
    WHEN 'engine' THEN 10 WHEN 'foundry' THEN 50 WHEN 'enterprise' THEN 500 ELSE 0 END included,
    coalesce((SELECT additional FROM attendance_private.capacity WHERE site_id=s),0) authorized),
  usage AS (SELECT count(*) used FROM public.attendance_employees e WHERE e.site_id=s AND e.enrollment_state='active'
    AND NOT public.site_user_has_effective_access(s,e.user_id))
  SELECT jsonb_build_object('included',included,'active',used,'additional',greatest(0,used-included),'authorizedAdditional',authorized) FROM limits,usage;
$$;
CREATE FUNCTION public.attendance_capacity_summary(p_site_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ BEGIN
  IF NOT public.attendance_is_admin(p_site_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN attendance_private.usage(p_site_id);
END $$;
CREATE FUNCTION public.attendance_set_capacity(p_site_id uuid,p_additional integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ BEGIN
  PERFORM attendance_private.lock_site(p_site_id,true);
  IF NOT EXISTS (SELECT FROM public.sites WHERE id=p_site_id AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Billing owner required'; END IF;
  IF p_additional < (attendance_private.usage(p_site_id)->>'additional')::integer THEN RAISE EXCEPTION 'Below current usage'; END IF;
  INSERT INTO attendance_private.capacity VALUES(p_site_id,p_additional,auth.uid(),now()) ON CONFLICT(site_id)
    DO UPDATE SET additional=excluded.additional,authorized_by=excluded.authorized_by,updated_at=now();
END $$;
CREATE FUNCTION public.attendance_set_domain_rule(p_site_id uuid,p_domain text,p_location_id uuid,p_enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN
  PERFORM attendance_private.lock_site(p_site_id,true);
  IF p_enabled THEN
    PERFORM attendance_private.check_location(p_site_id,p_location_id);
    IF NOT EXISTS (SELECT FROM attendance_private.domain_proofs WHERE site_id=p_site_id AND domain=p_domain AND valid_until>now())
      THEN RAISE EXCEPTION 'Current corporate domain proof required'; END IF;
    INSERT INTO attendance_private.domain_rules VALUES(p_site_id,p_domain,p_location_id,auth.uid()) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM attendance_private.domain_rules WHERE site_id=p_site_id AND domain=p_domain AND location_id=p_location_id; END IF;
END $$;

-- Caller has locked the site and verified the identity/decision. Admission is shared by all paths.
CREATE FUNCTION attendance_private.eligible_domain(s uuid,l uuid,mailbox text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT r.domain FROM attendance_private.domain_rules r JOIN attendance_private.domain_proofs p USING(site_id,domain)
  WHERE r.site_id=s AND r.location_id=l AND r.domain=split_part(mailbox,'@',2) AND p.valid_until>statement_timestamp();
$$;
CREATE FUNCTION attendance_private.activate(e public.attendance_employees,l uuid,why text,domain_rule text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE u jsonb; fits boolean;
BEGIN
  PERFORM attendance_private.check_location(e.site_id,l);
  IF e.user_id IS NULL THEN RAISE EXCEPTION 'Employee must claim identity first'; END IF;
  u:=attendance_private.usage(e.site_id);
  fits:=e.enrollment_state='active' OR public.site_user_has_effective_access(e.site_id,e.user_id)
    OR (u->>'active')::integer < (u->>'included')::integer+(u->>'authorizedAdditional')::integer;
  IF e.location_id IS DISTINCT FROM l THEN DELETE FROM public.attendance_employee_locations
    WHERE site_id=e.site_id AND employee_id=e.id AND location_id=e.location_id; END IF;
  -- A pending capacity retry is a read, not a new decision/event on every scan.
  IF NOT fits AND e.pending_reason='capacity' AND e.location_id=l AND e.capacity_domain IS NOT DISTINCT FROM domain_rule THEN RETURN e.id; END IF;
  UPDATE public.attendance_employees SET employment_active=employment_active OR fits OR domain_rule IS NULL,
    location_id=l,enrollment_state=CASE WHEN fits THEN 'active' ELSE 'pending' END,
    pending_reason=CASE WHEN NOT fits THEN 'capacity' END,capacity_domain=CASE WHEN NOT fits THEN domain_rule END WHERE id=e.id RETURNING * INTO e;
  INSERT INTO public.attendance_employee_locations VALUES(e.site_id,e.id,l) ON CONFLICT DO NOTHING;
  PERFORM attendance_private.event(e,CASE WHEN fits THEN why ELSE 'Waiting for authorized attendance capacity: '||why END);
  RETURN e.id;
END $$;

CREATE FUNCTION public.attendance_provision_employee(p_site_id uuid,p_display_name text,p_email text,p_location_id uuid,p_enable_attendance boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.attendance_employees; mailbox text:=lower(btrim(p_email)); was_pending boolean;
BEGIN
  PERFORM attendance_private.lock_site(p_site_id,true);
  IF p_location_id IS NOT NULL THEN PERFORM attendance_private.check_location(p_site_id,p_location_id); END IF;
  IF mailbox IS NOT NULL THEN
    IF length(mailbox)>254 OR mailbox !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid invitation email'; END IF;
    SELECT emp.* INTO e FROM attendance_private.invites i JOIN public.attendance_employees emp ON emp.id=i.employee_id
      WHERE i.site_id=p_site_id AND i.email=mailbox;
    IF FOUND THEN
      IF e.display_name IS DISTINCT FROM btrim(p_display_name) OR e.location_id IS DISTINCT FROM p_location_id
        OR NOT EXISTS(SELECT FROM attendance_private.invites WHERE employee_id=e.id AND auto_enroll=p_enable_attendance)
        THEN RAISE EXCEPTION 'Conflicting invitation: review the existing profile'; END IF;
      RETURN e.id;
    END IF;
    -- Signup can win the site lock before the import. Reuse only an independently confirmed mailbox.
    SELECT emp.* INTO e FROM auth.users u JOIN public.attendance_employees emp ON emp.user_id=u.id
    WHERE emp.site_id=p_site_id AND lower(u.email)=mailbox AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND NOT u.is_anonymous
      AND (u.banned_until IS NULL OR u.banned_until<=now());
    IF FOUND AND (e.enrollment_state<>'pending' OR e.pending_reason<>'review') THEN RAISE EXCEPTION 'Existing employment requires review'; END IF;
  END IF;
  was_pending:=e.id IS NOT NULL;
  IF NOT was_pending THEN
    INSERT INTO public.attendance_employees(site_id,display_name,employment_active,location_id,pending_reason)
      VALUES(p_site_id,btrim(p_display_name),true,p_location_id,'unclaimed') RETURNING * INTO e;
  ELSE
    UPDATE public.attendance_employees SET display_name=btrim(p_display_name),employment_active=true,location_id=p_location_id
      WHERE id=e.id RETURNING * INTO e;
  END IF;
  IF mailbox IS NOT NULL THEN INSERT INTO attendance_private.invites VALUES(p_site_id,mailbox,e.id,p_enable_attendance); END IF;
  IF p_location_id IS NOT NULL THEN INSERT INTO public.attendance_employee_locations VALUES(p_site_id,e.id,p_location_id) ON CONFLICT DO NOTHING; END IF;
  PERFORM attendance_private.event(e,'Employer provisioned profile');
  IF was_pending AND p_enable_attendance AND p_location_id IS NOT NULL THEN RETURN attendance_private.activate(e,p_location_id,'Employer provisioned verified applicant'); END IF;
  RETURN e.id;
END $$;

CREATE FUNCTION public.attendance_request_enrollment(p_site_id uuid,p_location_id uuid,p_display_name text,p_channel text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.attendance_employees; invited public.attendance_employees; mailbox text; corporate text; claim_auto boolean;
BEGIN
  PERFORM attendance_private.lock_site(p_site_id,false);
  PERFORM attendance_private.check_location(p_site_id,p_location_id);
  IF p_channel IS NULL OR p_channel NOT IN ('web','whatsapp') THEN RAISE EXCEPTION 'Invalid enrollment channel'; END IF;
  SELECT CASE WHEN email_confirmed_at IS NOT NULL THEN lower(email) END INTO mailbox FROM auth.users WHERE id=auth.uid()
    AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now()) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign in to register'; END IF;
  corporate:=attendance_private.eligible_domain(p_site_id,p_location_id,mailbox);
  SELECT * INTO e FROM public.attendance_employees WHERE site_id=p_site_id AND user_id=auth.uid();
  SELECT emp.* INTO invited FROM attendance_private.invites i JOIN public.attendance_employees emp ON emp.id=i.employee_id
    WHERE i.site_id=p_site_id AND i.email=mailbox;
  IF e.id IS NOT NULL THEN
    -- A later email change is not authority to take over a second profile.
    IF invited.id IS NOT NULL AND invited.id<>e.id THEN
      -- A phone-only applicant may subsequently verify the prearranged email. Discard only
      -- the never-approved application shell; it has no punches or employee assignments.
      -- Preserve the original private receipt with the stable HR profile. Never merge
      -- an application that has a decision, assignment, or previous employment.
      IF invited.user_id IS NULL AND invited.pending_reason='unclaimed' AND e.pending_reason='review' AND NOT e.employment_active
        AND NOT EXISTS(SELECT FROM public.attendance_enrollment_events WHERE employee_id=e.id AND reason<>'Submitted for review')
        AND NOT EXISTS(SELECT FROM public.attendance_employee_locations WHERE employee_id=e.id) THEN
        UPDATE public.attendance_enrollment_events SET employee_id=invited.id WHERE employee_id=e.id;
        DELETE FROM public.attendance_employees WHERE id=e.id;
        e:=NULL;
      ELSE RETURN e.id; END IF;
    END IF;
  END IF;
  IF e.id IS NOT NULL THEN
    IF e.pending_reason='capacity' THEN
      IF e.capacity_domain IS NULL OR e.capacity_domain=attendance_private.eligible_domain(p_site_id,e.location_id,mailbox) THEN
        RETURN attendance_private.activate(e,e.location_id,'Capacity retry',e.capacity_domain); END IF;
      UPDATE public.attendance_employees SET pending_reason='review',capacity_domain=NULL WHERE id=e.id RETURNING * INTO e;
      PERFORM attendance_private.event(e,'Corporate eligibility requires review');
    ELSIF e.pending_reason='review' AND NOT e.employment_active AND corporate IS NOT NULL AND invited.id IS NULL THEN
      RETURN attendance_private.activate(e,p_location_id,'Verified corporate mailbox and branch rule',corporate);
    END IF;
    RETURN e.id;
  END IF;
  IF invited.user_id IS NOT NULL THEN mailbox:=NULL; END IF;
  IF invited.id IS NOT NULL AND invited.user_id IS NULL THEN
    UPDATE public.attendance_employees SET user_id=auth.uid(),requested_location_id=p_location_id,request_channel=p_channel,
      pending_reason=CASE WHEN pending_reason='unclaimed' THEN 'review' ELSE pending_reason END WHERE id=invited.id RETURNING * INTO e;
    PERFORM attendance_private.event(e,'Claimed with verified invitation email');
    SELECT auto_enroll INTO claim_auto FROM attendance_private.invites WHERE employee_id=invited.id;
    IF claim_auto AND invited.pending_reason='unclaimed' AND invited.employment_active AND invited.location_id IS NOT NULL THEN
      RETURN attendance_private.activate(e,invited.location_id,'Verified employer invitation'); END IF;
    RETURN e.id;
  END IF;
  INSERT INTO public.attendance_employees(site_id,user_id,display_name,requested_location_id,request_channel,pending_reason)
    VALUES(p_site_id,auth.uid(),btrim(p_display_name),p_location_id,p_channel,'review') RETURNING * INTO e;
  PERFORM attendance_private.event(e,'Submitted for review');
  IF corporate IS NOT NULL AND mailbox IS NOT NULL THEN
    RETURN attendance_private.activate(e,p_location_id,'Verified corporate mailbox and branch rule',corporate); END IF;
  RETURN e.id;
END $$;

CREATE FUNCTION public.attendance_decide_enrollment(p_employee_id uuid,p_decision text,p_location_id uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE e public.attendance_employees; s uuid;
BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id;
  PERFORM attendance_private.lock_site(s,true);
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Reason required'; END IF;
  SELECT * INTO STRICT e FROM public.attendance_employees WHERE id=p_employee_id;
  IF p_decision='active' THEN
    IF e.enrollment_state='deactivated' AND NOT e.employment_active THEN RAISE EXCEPTION 'Employment terminated'; END IF;
    RETURN attendance_private.activate(e,p_location_id,btrim(p_reason));
  ELSIF p_decision='verify' AND e.enrollment_state='pending' THEN
    UPDATE public.attendance_employees SET pending_reason='verification' WHERE id=e.id RETURNING * INTO e;
  ELSIF p_decision='terminated' OR (p_decision='deactivated' AND e.employment_active) OR (p_decision='rejected' AND e.enrollment_state='pending') THEN
    UPDATE public.attendance_employees SET enrollment_state=CASE WHEN p_decision='terminated' THEN 'deactivated' ELSE p_decision END,
      pending_reason=NULL,employment_active=CASE WHEN p_decision='terminated' THEN false ELSE employment_active END WHERE id=e.id RETURNING * INTO e;
  ELSE RAISE EXCEPTION 'Invalid enrollment decision'; END IF;
  PERFORM attendance_private.event(e,btrim(p_reason)); RETURN e.id;
END $$;
CREATE FUNCTION public.attendance_assign_location(p_employee_id uuid,p_location_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ DECLARE s uuid; BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id AND employment_active;
  PERFORM attendance_private.lock_site(s,true); PERFORM attendance_private.check_location(s,p_location_id);
  INSERT INTO public.attendance_employee_locations VALUES(s,p_employee_id,p_location_id) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.attendance_remove_location(p_employee_id uuid,p_location_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ DECLARE s uuid; BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id;
  PERFORM attendance_private.lock_site(s,true);
  IF EXISTS(SELECT FROM public.attendance_employees WHERE id=p_employee_id AND location_id=p_location_id) THEN
    RAISE EXCEPTION 'Reassign the primary branch first'; END IF;
  DELETE FROM public.attendance_employee_locations WHERE site_id=s AND employee_id=p_employee_id AND location_id=p_location_id;
END $$;

CREATE FUNCTION public.attendance_my_status(p_site_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ SELECT jsonb_build_object('id',e.id,'siteId',e.site_id,'displayName',e.display_name,
  'employmentActive',e.employment_active,'enrollmentState',e.enrollment_state,'pendingReason',e.pending_reason,
  'locationId',e.location_id,'requestedLocationId',e.requested_location_id)
  FROM public.attendance_employees e JOIN public.sites s ON s.id=e.site_id AND s.archived_at IS NULL
  WHERE e.site_id=p_site_id AND e.user_id=auth.uid() $$;

CREATE FUNCTION public.attendance_set_manager(p_employee_id uuid,p_manager_id uuid,p_effective_date date,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE s uuid; as_of date;
BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id;
  PERFORM attendance_private.lock_site(s,true);
  IF p_effective_date IS NULL OR p_effective_date < current_date OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
    OR NOT EXISTS (SELECT FROM public.attendance_employees WHERE id=p_employee_id AND employment_active)
    OR (p_manager_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.attendance_employees WHERE id=p_manager_id AND site_id=s AND employment_active))
    THEN RAISE EXCEPTION 'Invalid reporting assignment'; END IF;
  INSERT INTO attendance_private.reporting_lines VALUES(s,p_employee_id,p_manager_id,p_effective_date,p_reason,auth.uid());
  -- A future transfer can form a cycle even when the graph is acyclic on the edit date.
  FOR as_of IN SELECT DISTINCT effective_date FROM attendance_private.reporting_lines WHERE site_id=s AND effective_date>=p_effective_date LOOP
    IF EXISTS (WITH RECURSIVE chain(id) AS (SELECT p_manager_id UNION
      SELECT l.manager_id FROM chain c CROSS JOIN LATERAL (SELECT r.manager_id FROM attendance_private.reporting_lines r
        WHERE r.site_id=s AND r.employee_id=c.id AND r.effective_date<=as_of ORDER BY effective_date DESC LIMIT 1) l)
      SELECT FROM chain WHERE id=p_employee_id) THEN RAISE EXCEPTION 'Reporting cycle'; END IF;
  END LOOP;
END $$;
CREATE FUNCTION public.attendance_update_directory(p_employee_id uuid,p_display_name text,p_employee_number text,p_job_title text,p_department text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ DECLARE s uuid; BEGIN
  SELECT site_id INTO s FROM public.attendance_employees WHERE id=p_employee_id AND employment_active;
  PERFORM attendance_private.lock_site(s,true);
  IF greatest(length(p_employee_number),length(p_job_title),length(p_department))>160 THEN RAISE EXCEPTION 'Directory field too long'; END IF;
  UPDATE public.attendance_employees SET display_name=btrim(p_display_name),employee_number=nullif(btrim(p_employee_number),''),
    job_title=nullif(btrim(p_job_title),''),department=nullif(btrim(p_department),'') WHERE id=p_employee_id AND employment_active;
END $$;
CREATE FUNCTION public.attendance_directory(p_site_id uuid,p_search text DEFAULT '',p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS TABLE(id uuid,display_name text,location_id uuid,job_title text,department text,employee_number text,manager_id uuid,needs_reassignment boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ BEGIN
  IF NOT public.attendance_is_admin(p_site_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR length(p_search)>160 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  RETURN QUERY SELECT e.id,e.display_name,e.location_id,e.job_title,e.department,e.employee_number,m.id,l.manager_id IS NOT NULL AND m.id IS NULL
  FROM public.attendance_employees e LEFT JOIN LATERAL (SELECT r.manager_id FROM attendance_private.reporting_lines r
    WHERE r.site_id=e.site_id AND r.employee_id=e.id AND r.effective_date<=current_date ORDER BY r.effective_date DESC LIMIT 1) l ON true
  LEFT JOIN public.attendance_employees m ON m.id=l.manager_id AND m.employment_active
  WHERE e.site_id=p_site_id AND e.employment_active AND strpos(lower(concat_ws(' ',e.display_name,e.employee_number,e.department,e.job_title)),lower(coalesce(p_search,'')))>0
  ORDER BY lower(e.display_name),e.id LIMIT p_limit OFFSET p_offset;
END $$;

ALTER TABLE public.attendance_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_employee_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_enrollment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_employees,public.attendance_employee_locations,public.attendance_enrollment_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.attendance_employees,public.attendance_employee_locations,public.attendance_enrollment_events TO authenticated;
CREATE POLICY attendance_employee_admin ON public.attendance_employees FOR SELECT TO authenticated USING(public.attendance_is_admin(site_id));
CREATE POLICY attendance_location_admin ON public.attendance_employee_locations FOR SELECT TO authenticated USING(public.attendance_is_admin(site_id));
CREATE POLICY attendance_event_read ON public.attendance_enrollment_events FOR SELECT TO authenticated
  USING(public.attendance_is_admin(site_id) OR employee_id=(public.attendance_my_status(site_id)->>'id')::uuid);
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA attendance_private FROM PUBLIC,anon,authenticated,service_role;
-- Grant only this migration's explicit public API (never prefix-match existing functions).
DO $$ DECLARE f regprocedure; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.attendance_is_admin(uuid)'::regprocedure,'public.attendance_my_status(uuid)',
    'public.attendance_provision_employee(uuid,text,text,uuid,boolean)','public.attendance_request_enrollment(uuid,uuid,text,text)',
    'public.attendance_decide_enrollment(uuid,text,uuid,text)','public.attendance_assign_location(uuid,uuid)','public.attendance_remove_location(uuid,uuid)',
    'public.attendance_capacity_summary(uuid)','public.attendance_set_capacity(uuid,integer)',
    'public.attendance_set_domain_rule(uuid,text,uuid,boolean)','public.attendance_set_manager(uuid,uuid,date,text)',
    'public.attendance_update_directory(uuid,text,text,text,text)','public.attendance_directory(uuid,text,integer,integer)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f);
  END LOOP;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
