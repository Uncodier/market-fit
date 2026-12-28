BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION recruitment_private.eligible(s uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS(SELECT FROM public.site_members m JOIN auth.users a ON a.id=m.user_id
    WHERE m.site_id=s AND m.user_id=u AND m.status='active' AND m.restrict_to_assigned_only IS FALSE
      AND NOT ('recruitment'=ANY(coalesce(m.blocked_screens,'{}')))
      AND a.is_anonymous IS FALSE AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until<=now())
      AND NOT EXISTS(SELECT FROM public.site_member_location_restrictions r WHERE r.site_id=s AND r.site_member_id=m.id)
      AND public.site_user_has_effective_access(s,u) IS TRUE)
$$;

-- Resolve the live membership, not a role supplied in the request. Grants bind
-- both the membership row and its account. Rejoining does not inherit a grant.
CREATE FUNCTION recruitment_private.permission(s uuid) RETURNS recruitment_private.access LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE g recruitment_private.access;
BEGIN
  IF NOT EXISTS(SELECT FROM auth.users WHERE id=auth.uid() AND is_anonymous IS FALSE AND deleted_at IS NULL
    AND (banned_until IS NULL OR banned_until<=now())) OR public.current_user_has_site_location_restrictions(s) IS NOT FALSE
    OR public.current_user_site_role(s) IS NULL OR NOT EXISTS(SELECT FROM public.sites WHERE id=s AND archived_at IS NULL)
    THEN RAISE insufficient_privilege; END IF;
  IF public.current_user_site_role(s)='owner' AND public.attendance_is_admin(s) IS TRUE THEN
    g.role:='owner'; g.actor:=auth.uid(); g.site_id:=s;
  ELSE
    SELECT x.* INTO g FROM recruitment_private.access x JOIN public.site_members m ON (m.id,m.site_id,m.user_id)=(x.member,s,x.actor)
      WHERE x.site_id=s AND x.actor=auth.uid() AND x.until>=(now() AT TIME ZONE 'UTC')::date AND recruitment_private.eligible(s,x.actor);
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  END IF;
  RETURN g;
END $$;

CREATE FUNCTION recruitment_private.visible(g recruitment_private.access,job_id uuid,submission uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT g.role='owner' OR (job_id IS NOT NULL AND job_id=ANY(g.jobs) AND CASE g.role
    WHEN 'interviewer' THEN EXISTS(SELECT FROM recruitment_private.interviews i WHERE i.site_id=g.site_id AND i.application=submission
      AND i.interviewer=g.actor AND NOT i.cancelled)
    WHEN 'approver' THEN EXISTS(SELECT FROM recruitment_private.offers o WHERE o.site_id=g.site_id AND o.application=submission)
    ELSE true END)
$$;

CREATE FUNCTION public.recruitment_members(p_site uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (recruitment_private.permission(p_site)).role<>'owner' THEN RAISE insufficient_privilege; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(trim(m.name),''),m.email,'Member'),
    'role',x.role,'jobs',coalesce(x.jobs,'{}'),'until',x.until) ORDER BY m.name,m.id),'[]')
    FROM public.site_members m LEFT JOIN recruitment_private.access x ON (x.site_id,x.member,x.actor)=(p_site,m.id,m.user_id)
    WHERE m.site_id=p_site AND m.user_id<>auth.uid() AND (recruitment_private.eligible(p_site,m.user_id) OR x.member IS NOT NULL));
END $$;
REVOKE ALL ON FUNCTION public.recruitment_members(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_members(uuid) TO authenticated;

CREATE FUNCTION recruitment_private.delegate(s uuid,d jsonb) RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m public.site_members; targets uuid[]; expires date;
BEGIN
  SELECT * INTO STRICT m FROM public.site_members WHERE site_id=s AND user_id=(d->>'member')::uuid AND user_id<>auth.uid() FOR SHARE;
  IF d->>'action'='revoke' THEN
    DELETE FROM recruitment_private.access WHERE site_id=s AND member=m.id;
  ELSE
    SELECT array_agg(DISTINCT value::uuid) INTO targets FROM jsonb_array_elements_text(d->'jobs');
    expires:=(d->>'until')::date;
    IF recruitment_private.eligible(s,m.user_id) IS NOT TRUE OR expires NOT BETWEEN current_date AND current_date+365
      OR cardinality(targets) IS NULL OR cardinality(targets) NOT BETWEEN 1 AND 150
      OR cardinality(targets)<>(SELECT count(*) FROM recruitment_private.openings WHERE site_id=s AND id=ANY(targets))
      THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO recruitment_private.access(site_id,member,actor,role,jobs,until) VALUES(s,m.id,m.user_id,d->>'role',targets,expires)
      ON CONFLICT(site_id,member) DO UPDATE SET actor=excluded.actor,role=excluded.role,jobs=excluded.jobs,until=excluded.until;
  END IF;
  RETURN m.id;
END $$;

CREATE FUNCTION recruitment_private.closed(s uuid,c uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT NOT EXISTS(SELECT FROM recruitment_private.applications a WHERE a.site_id=s AND a.candidate=c
    AND a.stage NOT IN ('Rejected','Withdrawn','Declined','Hired'))
$$;
CREATE FUNCTION recruitment_private.due(s uuid,c uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT recruitment_private.closed(s,c) AND EXISTS(SELECT FROM recruitment_private.candidates p WHERE p.site_id=s AND p.id=c
    AND p.erased_at IS NULL AND greatest(p.created,(SELECT max(a.changed) FROM recruitment_private.applications a
      WHERE a.site_id=s AND a.candidate=c)) < now()-make_interval(days=>coalesce((SELECT retention FROM recruitment_private.portals WHERE site_id=s),365)))
$$;
CREATE FUNCTION recruitment_private.erase(s uuid,c uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NOT recruitment_private.closed(s,c) THEN RAISE invalid_parameter_value; END IF;
  UPDATE recruitment_private.candidates SET name='Removed candidate',email='removed@example.invalid',consent=false,erased_at=now()
    WHERE site_id=s AND id=c AND erased_at IS NULL;
  IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  UPDATE recruitment_private.receipts SET fingerprint=NULL,withdrawal_hash=NULL WHERE site_id=s AND candidate=c;
  UPDATE recruitment_private.interviews SET evidence=NULL,rating=NULL FROM recruitment_private.applications a
    WHERE a.site_id=s AND a.candidate=c AND interviews.site_id=s AND interviews.application=a.id;
  UPDATE recruitment_private.talent_pool SET resume='Removed' WHERE site_id=s AND candidate=c;
  UPDATE recruitment_private.applications SET resume='Removed',closed_reason=NULL,version=version+1 WHERE site_id=s AND candidate=c;
  INSERT INTO recruitment_private.activity(site_id,target,actor,event) VALUES(s,c,auth.uid(),'Personal details removed');
END $$;

CREATE FUNCTION recruitment_private.schedule(s uuid,a uuid,d jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE who uuid:=coalesce((d->>'interviewer')::uuid,auth.uid()); t timestamptz:=(d->>'starts')::timestamptz;
  minutes integer:=coalesce((d->>'minutes')::int,60); finish timestamptz; opening uuid;
BEGIN
  SELECT job INTO STRICT opening FROM recruitment_private.applications WHERE site_id=s AND id=a;
  IF who<>auth.uid() AND NOT EXISTS(SELECT FROM recruitment_private.access g JOIN public.site_members m ON m.id=g.member AND m.user_id=g.actor AND m.site_id=s
    WHERE g.site_id=s AND g.actor=who AND g.role='interviewer' AND opening=ANY(g.jobs) AND g.until>=t::date AND recruitment_private.eligible(s,who))
    THEN RAISE insufficient_privilege; END IF;
  IF t IS NULL OR NOT isfinite(t) OR t<=now() OR t>now()+interval '2 years' OR minutes NOT BETWEEN 15 AND 240 THEN RAISE invalid_parameter_value; END IF;
  finish:=t+make_interval(mins=>minutes);
  PERFORM pg_advisory_xact_lock(hashtextextended(who::text,0));
  IF EXISTS(SELECT FROM recruitment_private.interviews WHERE interviewer=who AND NOT cancelled AND starts<finish AND ends>t)
    OR EXISTS(SELECT FROM public.tasks task WHERE task.site_id=s AND task.assignee=who AND task.type='meeting'
      AND coalesce(task.status,'') NOT IN ('cancelled','canceled','failed') AND task.scheduled_date<finish
      AND CASE WHEN pg_input_is_valid(task.metadata#>>'{_calendar_context,end_time}','timestamp with time zone')
        THEN (task.metadata#>>'{_calendar_context,end_time}')::timestamptz ELSE task.scheduled_date+interval '1 hour' END>t)
    THEN RAISE EXCEPTION 'Interview unavailable' USING ERRCODE='23P01'; END IF;
  INSERT INTO recruitment_private.interviews(site_id,application,starts,ends,interviewer) VALUES(s,a,t,finish,who);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA recruitment_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;