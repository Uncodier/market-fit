BEGIN;
SET LOCAL lock_timeout='5s';

-- Immutable versions. NULL entry/exit removes this override (history remains).
CREATE TABLE attendance_private.workforce_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES public.sites,
  branch_id uuid, department text CHECK (length(department) BETWEEN 1 AND 160 AND department=btrim(department)),
  entry_rule text CHECK (entry_rule IN ('assigned','base')), exit_rule text CHECK (exit_rule IN ('same','rotating','remote')),
  configured_by uuid NOT NULL, configured_at timestamptz NOT NULL DEFAULT clock_timestamp(), revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  CHECK (branch_id IS NULL OR department IS NULL), CHECK ((entry_rule IS NULL)=(exit_rule IS NULL)),
  UNIQUE(site_id,id), FOREIGN KEY(site_id,branch_id) REFERENCES public.locations(site_id,id)
);
CREATE INDEX attendance_rule_scope ON attendance_private.workforce_rules(site_id,branch_id,department,revision DESC);
ALTER TABLE attendance_private.workforce_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.workforce_rules FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.attendance_punches DROP CONSTRAINT attendance_punches_channel_check,
  DROP CONSTRAINT attendance_punches_presence_result_check,
  ADD COLUMN workforce_rule_id uuid, ADD COLUMN opening_id uuid, ADD COLUMN previous_event_id uuid, ADD COLUMN opened_at_base boolean NOT NULL DEFAULT false,
  ADD COLUMN scan_location_id uuid, ADD COLUMN scan_version integer,
  ADD FOREIGN KEY(site_id,workforce_rule_id) REFERENCES attendance_private.workforce_rules(site_id,id),
  ADD FOREIGN KEY(site_id,employee_id,location_id,opening_id) REFERENCES public.attendance_punches(site_id,employee_id,location_id,id),
  ADD FOREIGN KEY(site_id,scan_location_id,scan_version) REFERENCES public.attendance_sign_policies(site_id,location_id,version),
  ADD CHECK ((scan_location_id IS NULL)=(scan_version IS NULL)),
  ADD CHECK ((channel='static_web' AND presence_result='within_radius' AND
     (scan_location_id IS NULL OR scan_location_id=location_id OR (opening_id IS NOT NULL AND workforce_rule_id IS NOT NULL AND action='out')))
    OR (channel='remote_web' AND presence_result='remote_authorized' AND scan_location_id IS NULL AND opening_id IS NOT NULL AND workforce_rule_id IS NOT NULL AND action='out'));

CREATE FUNCTION attendance_private.scope_rule(s uuid,b uuid,d text) RETURNS attendance_private.workforce_rules
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT r FROM attendance_private.workforce_rules r WHERE site_id=s
  AND branch_id IS NOT DISTINCT FROM b AND department IS NOT DISTINCT FROM d ORDER BY revision DESC LIMIT 1 $$;
CREATE FUNCTION attendance_private.effective_rule(s uuid,b uuid,d text) RETURNS attendance_private.workforce_rules
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT r FROM (VALUES(1,b,NULL::text),(2,NULL::uuid,d),(3,NULL::uuid,NULL::text)) v(priority,branch,dept)
  CROSS JOIN LATERAL attendance_private.scope_rule(s,v.branch,v.dept) r WHERE r.entry_rule IS NOT NULL AND (v.priority<>2 OR d IS NOT NULL)
  ORDER BY v.priority LIMIT 1 $$;

CREATE FUNCTION public.attendance_workforce_rule(p_site uuid,p_branch uuid,p_department text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r attendance_private.workforce_rules;
BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_branch IS NOT NULL THEN PERFORM attendance_private.check_location(p_site,p_branch); END IF;
  IF p_department IS NOT NULL AND (length(btrim(p_department)) NOT BETWEEN 1 AND 160 OR p_branch IS NOT NULL) THEN RAISE EXCEPTION 'Invalid scope'; END IF;
  r:=attendance_private.scope_rule(p_site,p_branch,btrim(p_department));
  RETURN jsonb_build_object('id',r.id,'entry',r.entry_rule,'exit',r.exit_rule);
END $$;
CREATE FUNCTION public.attendance_set_workforce_rule(p_site uuid,p_branch uuid,p_department text,p_entry text,p_exit text,p_previous uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_rule jsonb;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  current_rule:=public.attendance_workforce_rule(p_site,p_branch,p_department);
  IF (current_rule->>'id')::uuid IS DISTINCT FROM p_previous THEN RAISE EXCEPTION 'Policy changed; reload'; END IF;
  INSERT INTO attendance_private.workforce_rules(site_id,branch_id,department,entry_rule,exit_rule,configured_by)
    VALUES(p_site,p_branch,btrim(p_department),p_entry,p_exit,auth.uid());
  RETURN public.attendance_workforce_rule(p_site,p_branch,p_department);
END $$;

-- Include independently approved incidents in shift order, but an unscanned
-- correction cannot serve as evidence for a remote/rotating checkout.
CREATE FUNCTION attendance_private.latest_event(e uuid) RETURNS TABLE(id uuid,action text,branch uuid,at_time timestamptz)
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT * FROM (
  SELECT p.id,p.action,p.location_id,coalesce(c.proposed_at,p.recorded_at) FROM public.attendance_punches p
    LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved' WHERE p.employee_id=e
  UNION ALL SELECT c.id,c.action,c.location_id,c.proposed_at FROM public.attendance_corrections c
    WHERE c.employee_id=e AND c.status='approved' AND c.punch_id IS NULL) ev ORDER BY 4 DESC,1 DESC LIMIT 1 $$;

CREATE FUNCTION attendance_private.current_worker(s uuid) RETURNS public.attendance_employees LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT e FROM public.attendance_employees e JOIN auth.users u ON u.id=e.user_id AND u.deleted_at IS NULL AND u.is_anonymous IS FALSE
  JOIN public.sites t ON t.id=e.site_id AND t.archived_at IS NULL
  WHERE e.site_id=s AND e.user_id=auth.uid() AND e.employment_active AND e.enrollment_state='active' $$;
CREATE FUNCTION attendance_private.assigned(s uuid,e uuid,b uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS(SELECT FROM public.attendance_employee_locations a JOIN public.locations l ON (l.site_id,l.id)=(a.site_id,a.location_id)
    WHERE a.site_id=s AND a.employee_id=e AND a.location_id=b AND l.is_active) $$;

-- A preview is not authorization. Confirmation recomputes this plan while
-- holding the site, employee, branch, sign and assignment locks.
CREATE FUNCTION attendance_private.plan(e public.attendance_employees,b uuid) RETURNS TABLE(
  next_action text, rule_id uuid, entry_rule text, exit_rule text, previous_id uuid, opening public.attendance_punches)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE prev record; rule attendance_private.workforce_rules; origin uuid; extended boolean;
BEGIN
  SELECT * INTO prev FROM attendance_private.latest_event(e.id);
  origin:=CASE WHEN prev.action='in' THEN prev.branch ELSE b END;
  rule:=attendance_private.effective_rule(e.site_id,origin,e.department);
  rule_id:=rule.id; entry_rule:=coalesce(rule.entry_rule,'assigned'); exit_rule:=coalesce(rule.exit_rule,'same'); previous_id:=prev.id;
  IF prev.action IS DISTINCT FROM 'in' THEN
    IF b IS NOT NULL AND (entry_rule='assigned' OR e.location_id=b) THEN next_action:='in'; END IF;
  ELSE
    SELECT * INTO opening FROM public.attendance_punches p WHERE p.id=prev.id AND p.action='in' AND p.employee_id=e.id;
    extended:=rule.id IS NOT NULL AND opening.workforce_rule_id=rule.id AND opening.recorded_by=auth.uid()
      AND attendance_private.assigned(e.site_id,e.id,origin);
    IF extended IS NOT TRUE OR (exit_rule='remote' AND (NOT opening.opened_at_base OR e.location_id<>origin)) THEN exit_rule:='same'; END IF;
    IF b=origin OR (b IS NOT NULL AND exit_rule='rotating') OR (b IS NULL AND exit_rule='remote') THEN next_action:='out'; END IF;
  END IF;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION public.attendance_resolve_scan(p_token uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.attendance_sign_policies; branch text; e public.attendance_employees; plan record; eligible boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO STRICT s FROM public.attendance_sign_policies WHERE token=p_token;
  SELECT l.name INTO STRICT branch FROM public.locations l JOIN public.sites t ON t.id=l.site_id
    WHERE l.site_id=s.site_id AND l.id=s.location_id AND l.is_active AND t.archived_at IS NULL;
  e:=attendance_private.current_worker(s.site_id); eligible:=attendance_private.assigned(s.site_id,e.id,s.location_id);
  SELECT * INTO plan FROM attendance_private.plan(e,s.location_id);
  RETURN jsonb_build_object('siteId',s.site_id,'locationId',s.location_id,'branchName',branch,'timeZone',s.time_zone,'version',s.version,
    'radiusMeters',s.radius_m,'maxAccuracyMeters',s.accuracy_m,'eligible',eligible,'nextAction',CASE WHEN eligible THEN plan.next_action END)
    || CASE WHEN eligible THEN jsonb_build_object('ruleId',plan.rule_id,'entryRule',plan.entry_rule,'exitRule',plan.exit_rule,'previousId',plan.previous_id) ELSE '{}'::jsonb END;
END $$;

CREATE OR REPLACE FUNCTION public.attendance_punch_receipt(p public.attendance_punches) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',p.id,'siteId',p.site_id,'employeeId',p.employee_id,'locationId',p.location_id,'action',p.action,
    'recordedAt',p.recorded_at,'timeZone',coalesce(s.time_zone,p.time_zone),'version',p.policy_version,'status','confirmed','channel',p.channel,
    'presenceResult',p.presence_result,'ruleId',p.workforce_rule_id,'openingId',p.opening_id,'scanLocationId',CASE WHEN p.channel='static_web' THEN coalesce(p.scan_location_id,p.location_id) END,
    'scanVersion',CASE WHEN p.channel='static_web' THEN coalesce(p.scan_version,p.policy_version) END)
  FROM (VALUES(1)) v(i) LEFT JOIN public.attendance_sign_policies s ON (s.site_id,s.location_id,s.version)=(p.site_id,p.scan_location_id,p.scan_version) $$;

CREATE FUNCTION public.attendance_remote_status(p_site uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.attendance_employees; plan record; branch text;
BEGIN
  e:=attendance_private.current_worker(p_site);
  IF e.id IS NULL THEN RAISE EXCEPTION 'Enrollment unavailable'; END IF;
  SELECT * INTO plan FROM attendance_private.plan(e,NULL);
  IF plan.next_action IS DISTINCT FROM 'out' THEN RETURN jsonb_build_object('available',false); END IF;
  SELECT l.name INTO branch FROM public.locations l WHERE l.id=(plan.opening).location_id AND l.site_id=p_site;
  RETURN jsonb_build_object('available',true,'openingId',plan.previous_id,'ruleId',plan.rule_id,'branchName',branch,'timeZone',(plan.opening).time_zone);
END $$;

CREATE FUNCTION attendance_private.confirm(sid uuid,token_arg uuid,sign_ver integer,act text,req uuid,lat float8,lon float8,
  accuracy float8,captured timestamptz,remote boolean,guarded boolean,expected_rule uuid,expected_prev uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.attendance_sign_policies; e public.attendance_employees; plan record; prior public.attendance_punches;
  orig public.attendance_punches; observed uuid; attribution uuid; ver integer; zone text; stamp timestamptz; h float8;
BEGIN
  IF auth.uid() IS NULL OR act IS NULL OR act NOT IN ('in','out') OR req IS NULL THEN RAISE EXCEPTION 'Invalid operation'; END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
  IF NOT remote THEN SELECT site_id INTO STRICT sid FROM public.attendance_sign_policies WHERE token=token_arg; END IF;
  PERFORM 1 FROM public.sites WHERE id=sid AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable'; END IF;
  IF NOT remote THEN
    SELECT * INTO STRICT s FROM public.attendance_sign_policies WHERE token=token_arg AND version=sign_ver FOR SHARE;
    observed:=s.location_id;
  END IF;
  -- Site-level admin writes take the exclusive site lock. Lock identity too,
  -- so deactivation/deletion and approval cannot race confirmation.
  SELECT emp.* INTO STRICT e FROM public.attendance_employees emp JOIN auth.users u ON u.id=emp.user_id
    WHERE emp.site_id=sid AND emp.user_id=auth.uid() AND emp.employment_active AND emp.enrollment_state='active'
      AND u.deleted_at IS NULL AND u.is_anonymous IS FALSE FOR UPDATE OF emp FOR SHARE OF u;
  SELECT * INTO prior FROM public.attendance_punches p WHERE p.employee_id=e.id AND p.request_id=req;
  IF FOUND THEN
    IF prior.action<>act OR prior.recorded_by<>auth.uid() OR remote<>(prior.channel='remote_web')
      OR (guarded AND (prior.previous_event_id,prior.workforce_rule_id) IS DISTINCT FROM (expected_prev,expected_rule))
      OR (NOT remote AND (coalesce(prior.scan_location_id,prior.location_id),coalesce(prior.scan_version,prior.policy_version)) IS DISTINCT FROM (observed,sign_ver))
      OR NOT attendance_private.assigned(sid,e.id,coalesce(observed,prior.location_id)) THEN RAISE EXCEPTION 'Request conflicts'; END IF;
    RETURN public.attendance_punch_receipt(prior);
  END IF;
  SELECT * INTO plan FROM attendance_private.plan(e,observed); orig:=plan.opening;
  IF plan.next_action IS DISTINCT FROM act OR (guarded AND (plan.rule_id,plan.previous_id) IS DISTINCT FROM (expected_rule,expected_prev))
    OR (NOT guarded AND plan.rule_id IS NOT NULL) THEN RAISE EXCEPTION 'Shift changed, policy changed or wrong checkout branch'; END IF;
  attribution:=coalesce(orig.location_id,observed);
  ver:=CASE WHEN attribution=observed THEN s.version ELSE orig.policy_version END;
  zone:=CASE WHEN attribution=observed THEN s.time_zone ELSE orig.time_zone END;
  PERFORM 1 FROM public.locations l JOIN public.attendance_employee_locations a ON (a.site_id,a.location_id)=(l.site_id,l.id)
    WHERE l.site_id=sid AND l.is_active AND a.employee_id=e.id AND l.id=attribution FOR SHARE OF l,a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  IF NOT remote THEN
    PERFORM 1 FROM public.locations l JOIN public.attendance_employee_locations a ON (a.site_id,a.location_id)=(l.site_id,l.id)
      WHERE l.site_id=sid AND l.is_active AND a.employee_id=e.id AND l.id=observed FOR SHARE OF l,a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  END IF;
  -- Capture time after waiting for locks, never from client GPS or shift start.
  stamp:=clock_timestamp();
  IF NOT remote THEN
    IF lat IS NULL OR lat NOT BETWEEN -90 AND 90 OR lon IS NULL OR lon NOT BETWEEN -180 AND 180
      OR accuracy IS NULL OR NOT (accuracy>0 AND accuracy<=s.accuracy_m) OR captured IS NULL
      OR captured NOT BETWEEN stamp-interval '60 seconds' AND stamp THEN RAISE EXCEPTION 'Current location required'; END IF;
    h:=sin(radians(lat-s.latitude)/2)^2+cos(radians(s.latitude))*cos(radians(lat))*sin(radians(lon-s.longitude)/2)^2;
    IF 12742000*asin(sqrt(least(1,greatest(0,h))))+accuracy>s.radius_m THEN RAISE EXCEPTION 'Outside branch radius'; END IF;
  END IF;
  INSERT INTO public.attendance_punches(site_id,employee_id,location_id,policy_version,time_zone,request_id,recorded_by,recorded_at,
    action,channel,presence_result,workforce_rule_id,opening_id,scan_location_id,scan_version,previous_event_id,opened_at_base)
  VALUES(sid,e.id,attribution,ver,zone,req,auth.uid(),stamp,act,CASE WHEN remote THEN 'remote_web' ELSE 'static_web' END,
    CASE WHEN remote THEN 'remote_authorized' ELSE 'within_radius' END,plan.rule_id,orig.id,observed,s.version,plan.previous_id,act='in' AND e.location_id=observed) RETURNING * INTO prior;
  RETURN public.attendance_punch_receipt(prior);
END $$;

CREATE OR REPLACE FUNCTION public.attendance_confirm_punch(p_token uuid,p_version integer,p_action text,p_request uuid,p_lat float8,p_lon float8,p_accuracy float8,p_captured timestamptz)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT attendance_private.confirm(NULL,p_token,p_version,p_action,p_request,p_lat,p_lon,p_accuracy,p_captured,false,false,NULL,NULL) $$;
CREATE FUNCTION public.attendance_confirm_scoped(p_token uuid,p_version integer,p_action text,p_request uuid,p_lat float8,p_lon float8,p_accuracy float8,p_captured timestamptz,p_rule uuid,p_previous uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT attendance_private.confirm(NULL,p_token,p_version,p_action,p_request,p_lat,p_lon,p_accuracy,p_captured,false,true,p_rule,p_previous) $$;
CREATE FUNCTION public.attendance_remote_checkout(p_site uuid,p_opening uuid,p_rule uuid,p_request uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT attendance_private.confirm(p_site,NULL,NULL,'out',p_request,NULL,NULL,NULL,NULL,true,true,p_rule,p_opening) $$;

REVOKE ALL ON FUNCTION attendance_private.scope_rule(uuid,uuid,text),attendance_private.effective_rule(uuid,uuid,text),
  attendance_private.latest_event(uuid),attendance_private.current_worker(uuid),attendance_private.assigned(uuid,uuid,uuid),
  attendance_private.plan(public.attendance_employees,uuid),attendance_private.confirm(uuid,uuid,integer,text,uuid,float8,float8,float8,timestamptz,boolean,boolean,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.attendance_workforce_rule(uuid,uuid,text),public.attendance_set_workforce_rule(uuid,uuid,text,text,text,uuid),
  public.attendance_remote_status(uuid),public.attendance_remote_checkout(uuid,uuid,uuid,uuid),
  public.attendance_confirm_scoped(uuid,integer,text,uuid,float8,float8,float8,timestamptz,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_workforce_rule(uuid,uuid,text),public.attendance_set_workforce_rule(uuid,uuid,text,text,text,uuid),
  public.attendance_remote_status(uuid),public.attendance_remote_checkout(uuid,uuid,uuid,uuid),
  public.attendance_confirm_scoped(uuid,integer,text,uuid,float8,float8,float8,timestamptz,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
