BEGIN;
CREATE FUNCTION recruitment_private.authorize(s uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF public.attendance_is_admin(s) IS NOT TRUE OR public.current_user_site_role(s) IS DISTINCT FROM 'owner'
    OR NOT EXISTS(SELECT FROM auth.users WHERE id=auth.uid() AND is_anonymous IS FALSE AND deleted_at IS NULL
      AND (banned_until IS NULL OR banned_until<=now())) THEN RAISE insufficient_privilege; END IF;
END $$;

CREATE FUNCTION public.recruitment_workspace(p_site uuid,p_page integer,p_search text,p_section text,p_job uuid DEFAULT NULL,p_stage text DEFAULT NULL,
  p_opening uuid DEFAULT NULL,p_sort text DEFAULT 'newest') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; g recruitment_private.access:=recruitment_private.permission(p_site);
BEGIN
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 100000 OR p_search IS NULL OR length(p_search)>100
    OR p_sort IS NULL OR p_sort NOT IN ('newest','oldest','name_asc','name_desc')
    OR (p_opening IS NOT NULL AND p_job IS NOT NULL)
    OR p_section IS NULL OR p_section NOT IN ('Overview','Jobs','Applications','Candidates','Interviews','Offers','Analytics')
    THEN RAISE invalid_parameter_value; END IF;
  WITH visible AS MATERIALIZED (
    SELECT id,job,stage,created,candidate FROM recruitment_private.inbox a
      WHERE a.site_id=p_site AND (p_opening IS NULL OR a.job=p_opening) AND recruitment_private.visible(g,a.job,a.id)
  ), matches AS MATERIALIZED (
    SELECT a.id,row_number() OVER (ORDER BY
      CASE WHEN p_sort='name_asc' THEN lower(c.name) END,
      CASE WHEN p_sort='name_desc' THEN lower(c.name) END DESC,
      CASE WHEN p_sort='oldest' THEN a.created END, a.created DESC,a.id DESC) AS position FROM visible a
      JOIN recruitment_private.candidates c ON (c.site_id,c.id)=(p_site,a.candidate)
      LEFT JOIN recruitment_private.openings j ON (j.site_id,j.id)=(p_site,a.job)
    WHERE (p_job IS NULL OR p_job=a.job) AND (p_stage IS NULL OR p_stage=a.stage)
      AND (a.id::text=p_search OR strpos(lower(concat_ws(' ',c.name,j.title,a.stage)),lower(trim(p_search)))>0)
      AND CASE p_section WHEN 'Interviews' THEN EXISTS(SELECT FROM recruitment_private.interviews WHERE site_id=p_site AND application=a.id AND NOT cancelled AND (g.role<>'interviewer' OR interviewer=g.actor))
        WHEN 'Offers' THEN g.role IN ('owner','approver') AND EXISTS(SELECT FROM recruitment_private.offers WHERE site_id=p_site AND application=a.id)
        WHEN 'Applications' THEN a.job IS NOT NULL WHEN 'Jobs' THEN false WHEN 'Analytics' THEN false
        WHEN 'Candidates' THEN c.erased_at IS NULL AND NOT EXISTS(SELECT FROM visible newer WHERE newer.candidate=a.candidate AND (p_job IS NULL OR newer.job=p_job) AND (newer.created,newer.id)>(a.created,a.id)) ELSE true END
  ), page AS (SELECT * FROM matches ORDER BY position LIMIT 25 OFFSET (p_page-1)*25)
  SELECT jsonb_build_object('total',(SELECT count(*) FROM matches),'today',(now() AT TIME ZONE 'UTC')::date,
    'role',g.role,'actor',g.actor,
    'portal',(SELECT to_jsonb(p)-'site_id' FROM recruitment_private.portals p WHERE site_id=p_site AND g.role='owner'),
    'jobs',coalesce((SELECT jsonb_agg((to_jsonb(j)-'site_id') || jsonb_build_object('active',l.is_active,'branchName',coalesce(l.name,j.location),
      'filled',(SELECT count(*) FROM visible v WHERE v.job=j.id AND v.stage='Hired')) ORDER BY j.created DESC)
      FROM recruitment_private.openings j JOIN public.locations l ON (l.site_id,l.id)=(p_site,j.branch)
      WHERE j.site_id=p_site AND (p_opening IS NULL OR j.id=p_opening) AND (g.role='owner' OR j.id=ANY(g.jobs))),'[]'),
    'metrics',jsonb_build_object('applications',(SELECT count(job) FROM visible),
      'hires',(SELECT count(*) FROM visible WHERE stage='Hired'),
      'avgDays',(SELECT round(avg(extract(epoch FROM h.created-v.created)/86400),1) FROM visible v JOIN recruitment_private.hires h ON h.application=v.id AND h.site_id=p_site),
      'sent',(SELECT count(DISTINCT v.id) FROM visible v JOIN recruitment_private.offers o ON o.application=v.id AND o.site_id=p_site WHERE o.sent_at IS NOT NULL AND g.role IN ('owner','approver')),
      'accepted',(SELECT count(DISTINCT v.id) FROM visible v JOIN recruitment_private.offers o ON o.application=v.id AND o.site_id=p_site WHERE o.accepted_at IS NOT NULL AND g.role IN ('owner','approver')),
      'feedback',(SELECT count(*) FROM visible v JOIN recruitment_private.interviews i ON i.application=v.id AND i.site_id=p_site WHERE i.ends<=now() AND NOT i.cancelled AND i.rating IS NULL AND v.stage='Interview' AND (g.role<>'interviewer' OR i.interviewer=g.actor)),
      'scheduled',(SELECT count(*) FROM visible v JOIN recruitment_private.interviews i ON i.application=v.id AND i.site_id=p_site WHERE i.ends>now() AND NOT i.cancelled AND (g.role<>'interviewer' OR i.interviewer=g.actor))),
    'counts',(SELECT coalesce(jsonb_object_agg(stage,n),'{}') FROM
      (SELECT stage,count(*) n FROM visible GROUP BY stage) q),
    'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'job',a.job,'candidate',a.candidate,'name',c.name,
      'email',CASE WHEN g.role IN ('owner','recruiter') AND c.erased_at IS NULL THEN c.email ELSE '' END,
      'consent',g.role IN ('owner','recruiter') AND c.consent,'stage',a.stage,'version',a.version,'created',a.created,
      'erased',c.erased_at IS NOT NULL,'due',g.role='owner' AND recruitment_private.due(p_site,c.id),
      'closed_reason',CASE WHEN g.role IN ('owner','recruiter','manager') THEN a.closed_reason END,
      'employee',h.employee,'contract',h.contract,
      'interviews',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'starts',i.starts,'ends',i.ends,'interviewer',i.interviewer,
        'cancelled',i.cancelled,'rating',i.rating) ORDER BY i.starts DESC) FROM recruitment_private.interviews i WHERE i.site_id=p_site AND i.application=a.id
        AND g.role<>'approver' AND (g.role<>'interviewer' OR i.interviewer=g.actor)),'[]'),
      'offer',(SELECT (to_jsonb(o)-'site_id'-'application') || jsonb_build_object('state',CASE WHEN o.state IN ('Draft','Approved','Sent') AND o.expires<(now() AT TIME ZONE 'UTC')::date THEN 'Expired' ELSE o.state END)
        FROM recruitment_private.offers o WHERE o.site_id=p_site AND o.application=a.id AND g.role IN ('owner','approver') ORDER BY o.created DESC,o.id LIMIT 1)) ORDER BY x.position)
      FROM page x JOIN recruitment_private.inbox a ON a.site_id=p_site AND a.id=x.id
      JOIN recruitment_private.candidates c ON (c.site_id,c.id)=(a.site_id,a.candidate)
      LEFT JOIN recruitment_private.hires h ON (h.site_id,h.application)=(a.site_id,a.id) AND g.role='owner'),'[]')) INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.recruitment_source(p_site uuid,p_employee uuid,p_contract uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM recruitment_private.authorize(p_site);
  RETURN (SELECT application FROM recruitment_private.hires WHERE site_id=p_site AND employee=p_employee
    AND (p_contract IS NULL OR contract=p_contract) ORDER BY created DESC,application LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.recruitment_source(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_source(uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.recruitment_review(p_site uuid,p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; g recruitment_private.access:=recruitment_private.permission(p_site);
BEGIN
  SELECT jsonb_build_object('resume',CASE WHEN g.role IN ('owner','recruiter') THEN a.resume ELSE '' END,
    'feedback',coalesce((SELECT jsonb_agg(evidence ORDER BY starts DESC) FROM recruitment_private.interviews
      WHERE site_id=p_site AND application=p_id AND evidence IS NOT NULL AND (g.role IN ('owner','manager','recruiter') OR (g.role='interviewer' AND interviewer=g.actor))),'[]'),
    'versions',coalesce((SELECT jsonb_agg(to_jsonb(o)-'site_id'-'application'-'id' ORDER BY created DESC) FROM recruitment_private.offers o
      WHERE site_id=p_site AND application=p_id AND g.role IN ('owner','approver')),'[]'),
    'submissions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',z.id,'title',coalesce(p.title,'Talent pool'),'stage',z.stage) ORDER BY z.created DESC)
      FROM recruitment_private.applications z LEFT JOIN recruitment_private.publications p ON (p.site_id,p.job,p.revision)=(p_site,z.job,z.publication)
      WHERE z.site_id=p_site AND z.candidate=a.candidate AND g.role IN ('owner','recruiter') AND recruitment_private.visible(g,z.job,z.id)),'[]'),
    'history',coalesce((SELECT jsonb_agg(event ORDER BY created) FROM (SELECT event,created FROM recruitment_private.activity
      WHERE site_id=p_site AND target=p_id AND g.role IN ('owner','manager','recruiter') AND event<>'Reviewed' ORDER BY created DESC LIMIT 100) recent),'[]'))
    INTO STRICT result FROM recruitment_private.inbox a WHERE site_id=p_site AND id=p_id AND recruitment_private.visible(g,a.job,a.id);
  INSERT INTO recruitment_private.activity VALUES(p_site,p_id,auth.uid(),'Reviewed',clock_timestamp());
  RETURN result;
END $$;

CREATE FUNCTION recruitment_private.confirm_hire(a recruitment_private.applications,j recruitment_private.openings,d jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c recruitment_private.candidates; o recruitment_private.offers; e uuid; s uuid:=a.site_id; m uuid:=(d->>'manager')::uuid;
BEGIN
  SELECT * INTO STRICT o FROM recruitment_private.offers WHERE site_id=s AND application=a.id AND state='Accepted'
    AND id=(d->>'offer')::uuid AND starts<=(now() AT TIME ZONE 'UTC')::date;
  IF a.stage<>'Offer' OR j.state NOT IN ('Open','Internal','Paused') OR d->'confirmed' IS DISTINCT FROM 'true'::jsonb
    OR (SELECT count(*) FROM recruitment_private.applications WHERE site_id=s AND job=j.id AND stage='Hired')>=j.capacity
    THEN RAISE invalid_parameter_value; END IF;
  PERFORM attendance_private.check_location(s,j.branch);
  SELECT * INTO STRICT c FROM recruitment_private.candidates WHERE site_id=s AND id=a.candidate;
  IF d->>'mode'='existing' THEN
    SELECT id INTO STRICT e FROM public.attendance_employees WHERE site_id=s AND id=(d->>'employee')::uuid AND employment_active FOR UPDATE;
    -- Selection is explicit; conflicting independent mailbox evidence must be resolved by HR.
    IF EXISTS(SELECT FROM attendance_private.invites v WHERE v.site_id=s AND v.email=c.email AND v.employee_id<>e)
      OR EXISTS(SELECT FROM public.attendance_employees x JOIN auth.users u ON x.user_id=u.id WHERE x.site_id=s AND x.id<>e
        AND u.email_confirmed_at IS NOT NULL AND lower(u.email)=c.email)
      OR EXISTS(SELECT FROM recruitment_private.hires h JOIN recruitment_private.applications prev ON (prev.site_id,prev.id)=(h.site_id,h.application)
        WHERE h.site_id=s AND prev.candidate=a.candidate AND h.employee<>e) THEN RAISE invalid_parameter_value; END IF;
  ELSIF d->>'mode'='new' THEN
    IF EXISTS(SELECT FROM public.attendance_employees x LEFT JOIN auth.users u ON x.user_id=u.id WHERE x.site_id=s
      AND (lower(x.display_name)=lower(c.name) OR lower(u.email)=c.email))
      OR EXISTS(SELECT FROM attendance_private.invites WHERE site_id=s AND email=c.email)
      OR EXISTS(SELECT FROM recruitment_private.hires h JOIN recruitment_private.applications prev ON (prev.site_id,prev.id)=(h.site_id,h.application)
        JOIN recruitment_private.candidates pc ON (pc.site_id,pc.id)=(prev.site_id,prev.candidate) WHERE h.site_id=s AND pc.email=c.email)
      THEN RAISE invalid_parameter_value; END IF;
    -- Require independent HR confirmation. Claim still requires a verified Auth mailbox.
    IF lower(trim(d->>'verifiedEmail')) IS DISTINCT FROM c.email OR c.erased_at IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
    e:=public.attendance_provision_employee(s,c.name,c.email,j.branch,false);
    PERFORM public.attendance_update_directory(e,c.name,NULL,j.title,j.department);
    IF m IS NOT NULL THEN PERFORM public.attendance_set_manager(e,m,current_date,'Confirmed hire'); END IF;
  ELSE RAISE invalid_parameter_value; END IF;
  IF EXISTS(SELECT FROM recruitment_private.hires h JOIN recruitment_private.applications prev ON (prev.site_id,prev.id)=(h.site_id,h.application)
    WHERE h.site_id=s AND h.employee=e AND prev.job=j.id) THEN RAISE invalid_parameter_value; END IF;
  IF d-ARRAY['id','offer','mode','employee','manager','action','version','confirmed','verifiedEmail']<>'{}' THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO recruitment_private.hires(site_id,application,offer,employee,actor,request) VALUES(s,a.id,o.id,e,auth.uid(),d-'verifiedEmail');
  IF (SELECT count(*) FROM recruitment_private.applications WHERE site_id=s AND job=j.id AND stage='Hired')+1=j.capacity THEN
    UPDATE recruitment_private.openings SET state='Filled',revision=gen_random_uuid() WHERE site_id=s AND id=j.id;
  END IF;
END $$;

CREATE FUNCTION public.recruitment_change(p_site uuid,p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' SET lock_timeout='5s' AS $$
DECLARE d jsonb:=p_data; op text:=d->>'action'; s uuid:=p_site; target uuid:=(d->>'id')::uuid;
  a recruitment_private.applications; j recruitment_private.openings; next_stage text; c uuid; status text;
  g recruitment_private.access:=recruitment_private.permission(p_site); reason text:=nullif(trim(d->>'reason'),'');
BEGIN
  PERFORM attendance_private.lock_site(s,false);
  g:=recruitment_private.permission(s);
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>40000 THEN RAISE invalid_parameter_value; END IF;
  IF op IS NULL OR NOT (g.role='owner' OR (g.role='recruiter' AND op IN ('apply','interview','cancel_interview','reschedule','stage','evaluate'))
    OR (g.role='interviewer' AND op='evaluate') OR (g.role='manager' AND op='stage') OR (g.role='approver' AND op='approve')) THEN RAISE insufficient_privilege; END IF;
  IF op IN ('grant','revoke') THEN
    target:=recruitment_private.delegate(s,d);
  ELSIF op='purge' AND d->'confirmed'='true'::jsonb THEN
    FOR c IN SELECT id FROM recruitment_private.candidates WHERE site_id=s AND erased_at IS NULL AND recruitment_private.due(s,id) ORDER BY created LIMIT 100 LOOP
      PERFORM recruitment_private.erase(s,c);
    END LOOP;
    target:=s;
  ELSIF op IN ('unsubscribe','forget') AND d->'confirmed'='true'::jsonb THEN
    SELECT candidate INTO STRICT c FROM recruitment_private.inbox WHERE site_id=s AND id=target;
    IF op='forget' THEN PERFORM recruitment_private.erase(s,c);
    ELSE UPDATE recruitment_private.candidates SET consent=false WHERE site_id=s AND id=c; END IF;
  ELSIF op='portal' THEN
    target:=s;
    INSERT INTO recruitment_private.portals(site_id,slug,name,about,notice,published,talent,retention)
    VALUES(s,d->>'slug',d->>'name',d->>'about',d->>'notice',(d->>'published')::boolean,(d->>'talent')::boolean,coalesce((d->>'retention')::int,365))
    ON CONFLICT(site_id) DO UPDATE SET name=excluded.name,about=excluded.about,notice=excluded.notice,
      published=excluded.published,talent=excluded.talent,retention=excluded.retention,revision=gen_random_uuid()
      WHERE portals.revision=(d->>'revision')::uuid AND portals.slug=excluded.slug;
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF op='job' THEN
    PERFORM attendance_private.check_location(s,(d->>'branch')::uuid);
    IF (SELECT count(*) FROM recruitment_private.openings WHERE site_id=s)>=150 THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO recruitment_private.openings(site_id,slug,title,department,branch,location,description,capacity,state)
      VALUES(s,d->>'slug',d->>'title',d->>'department',(d->>'branch')::uuid,d->>'location',d->>'description',(d->>'capacity')::integer,
        CASE WHEN (d->>'internal')::boolean THEN 'Internal' ELSE 'Draft' END) RETURNING id INTO target;
  ELSIF op='edit' THEN
    PERFORM attendance_private.check_location(s,(d->>'branch')::uuid);
    UPDATE recruitment_private.openings SET title=d->>'title',description=d->>'description',location=d->>'location',
      branch=(d->>'branch')::uuid,department=d->>'department',capacity=(d->>'capacity')::int,revision=gen_random_uuid()
      WHERE site_id=s AND id=target AND slug=d->>'slug' AND revision=(d->>'revision')::uuid AND state IN ('Draft','Closed','Internal')
        AND (d->>'capacity')::int>(SELECT count(*) FROM recruitment_private.applications q WHERE q.site_id=s AND q.job=target AND q.stage='Hired')
        AND NOT EXISTS(SELECT FROM recruitment_private.applications q WHERE q.site_id=s AND q.job=target AND q.stage='Offer');
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF op='publish' THEN
    status:=d->>'state';
    IF status='Open' THEN
      SELECT * INTO STRICT j FROM recruitment_private.openings WHERE site_id=s AND id=target;
      PERFORM attendance_private.check_location(s,j.branch);
    END IF;
    UPDATE recruitment_private.openings SET state=status,revision=gen_random_uuid()
      WHERE site_id=s AND id=target AND revision=(d->>'revision')::uuid AND
        ((state IN ('Draft','Paused','Closed') AND status='Open') OR (state='Open' AND status='Paused') OR (state IN ('Open','Paused') AND status='Closed'));
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF op='apply' THEN
    SELECT * INTO STRICT j FROM recruitment_private.openings WHERE site_id=s AND id=(d->>'job')::uuid AND state IN ('Open','Internal') FOR UPDATE;
    IF g.role<>'owner' AND (j.id=ANY(g.jobs)) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
    PERFORM attendance_private.check_location(s,j.branch);
    IF d->>'candidate' IS NOT NULL THEN
      SELECT id INTO STRICT c FROM recruitment_private.candidates WHERE site_id=s AND id=(d->>'candidate')::uuid AND consent AND erased_at IS NULL
        AND (g.role='owner' OR EXISTS(SELECT FROM recruitment_private.applications q WHERE q.site_id=s AND q.candidate=(d->>'candidate')::uuid AND q.job=ANY(g.jobs)));
    ELSE
      INSERT INTO recruitment_private.candidates(site_id,name,email,consent) VALUES(s,trim(d->>'name'),lower(trim(d->>'email')),false) RETURNING id INTO c;
    END IF;
    INSERT INTO recruitment_private.applications(site_id,candidate,job,request,resume,stage,publication)
      VALUES(s,c,j.id,(d->>'request')::uuid,trim(d->>'resume'),'Applied',j.revision) RETURNING id INTO target;
  ELSE
    SELECT * INTO STRICT a FROM recruitment_private.applications WHERE site_id=s AND id=target FOR UPDATE;
    IF recruitment_private.visible(g,a.job,a.id) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO STRICT j FROM recruitment_private.openings WHERE site_id=s AND id=a.job FOR UPDATE;
    IF op='hire' AND a.stage='Hired' AND EXISTS(SELECT FROM recruitment_private.hires h WHERE h.site_id=s AND h.application=target AND h.offer=(d->>'offer')::uuid
      AND h.request=d-'verifiedEmail' AND (d->>'mode'='existing' OR EXISTS(SELECT FROM attendance_private.invites v
        WHERE v.site_id=s AND v.employee_id=h.employee AND v.email=lower(trim(d->>'verifiedEmail')))))
      THEN RETURN target; END IF;
    IF a.version IS DISTINCT FROM (d->>'version')::int THEN RAISE serialization_failure; END IF;
    next_stage:=a.stage;
    IF op='stage' AND a.stage IN ('Applied','Screening','Interview') AND (d->>'stage' IN ('Rejected','Withdrawn') OR (a.stage='Applied' AND d->>'stage'='Screening')) THEN
      next_stage:=d->>'stage';
    ELSIF op IN ('cancel_interview','reschedule','interview') AND a.stage IN ('Applied','Screening','Interview') THEN
      IF op<>'interview' THEN
        UPDATE recruitment_private.interviews SET cancelled=true WHERE site_id=s AND application=target AND id=(d->>'interview')::uuid
          AND starts>now() AND NOT cancelled;
        IF NOT FOUND THEN RAISE serialization_failure; END IF;
      END IF;
      IF op<>'cancel_interview' THEN
        IF j.state NOT IN ('Open','Paused','Internal') THEN RAISE invalid_parameter_value; END IF;
        PERFORM attendance_private.check_location(s,j.branch);
        PERFORM recruitment_private.schedule(s,target,d);
      END IF;
      next_stage:='Interview';
      IF NOT EXISTS(SELECT FROM recruitment_private.interviews WHERE site_id=s AND application=target AND NOT cancelled) THEN next_stage:='Screening'; END IF;
    ELSIF op='evaluate' AND a.stage='Interview' AND d->>'rating' IS NOT NULL AND d->>'evidence' IS NOT NULL THEN
      UPDATE recruitment_private.interviews SET rating=(d->>'rating')::integer,evidence=d->>'evidence'
        WHERE site_id=s AND application=target AND interviewer=auth.uid() AND id=(d->>'interview')::uuid AND ends<=now() AND NOT cancelled AND evidence IS NULL;
      IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
    ELSIF op='offer' AND a.stage IN ('Applied','Screening','Interview') AND (d->>'expires')::date>=current_date THEN
      IF j.state NOT IN ('Open','Paused','Internal') OR scale((d->>'rate')::numeric)>4 THEN RAISE invalid_parameter_value; END IF;
      status:=CASE WHEN d->'draft'='true'::jsonb THEN 'Draft' ELSE 'Sent' END;
      INSERT INTO recruitment_private.offers(site_id,application,rate,currency,unit,starts,expires,state,sent_at)
        VALUES(s,target,(d->>'rate')::numeric,d->>'currency',d->>'unit',(d->>'starts')::date,(d->>'expires')::date,status,CASE WHEN status='Sent' THEN now() END);
      next_stage:='Offer';
    ELSIF op IN ('approve','send') AND a.stage='Offer' AND j.state IN ('Open','Paused','Internal') THEN
      status:=CASE WHEN op='approve' THEN 'Approved' ELSE 'Sent' END;
      UPDATE recruitment_private.offers SET state=status,sent_at=CASE WHEN status='Sent' THEN now() END
        WHERE site_id=s AND application=target AND id=(d->>'offer')::uuid AND expires>=current_date
          AND state=CASE WHEN op='approve' THEN 'Draft' ELSE 'Approved' END;
      IF NOT FOUND THEN RAISE serialization_failure; END IF;
    ELSIF op='resolve' AND a.stage='Offer' AND d->>'outcome' IN ('Withdrawn','Rejected') AND reason IS NOT NULL THEN
      UPDATE recruitment_private.offers SET state='Cancelled' WHERE site_id=s AND application=target AND id=(d->>'offer')::uuid
        AND state IN ('Draft','Approved','Sent','Accepted');
      IF NOT FOUND THEN RAISE serialization_failure; END IF;
      next_stage:=d->>'outcome';
    ELSIF op='respond' AND a.stage='Offer' AND d->>'state' IN ('Accepted','Declined','Withdrawn') THEN
      status:=d->>'state';
      UPDATE recruitment_private.offers SET state=status,accepted_at=CASE WHEN status='Accepted' THEN now() END
        WHERE site_id=s AND application=target AND id=(d->>'offer')::uuid
        AND ((state='Sent' AND expires>=current_date) OR (status='Withdrawn' AND state IN ('Draft','Approved','Sent')));
      IF NOT FOUND THEN RAISE serialization_failure; END IF;
      next_stage:=CASE status WHEN 'Withdrawn' THEN 'Screening' WHEN 'Declined' THEN 'Declined' ELSE 'Offer' END;
    ELSIF op='hire' THEN
      PERFORM recruitment_private.confirm_hire(a,j,d);
      next_stage:='Hired';
    ELSIF op='contract' AND a.stage='Hired' THEN
      IF EXISTS(SELECT FROM recruitment_private.hires WHERE site_id=s AND contract=(d->>'contract')::uuid) THEN
        RAISE EXCEPTION 'Contract already linked' USING ERRCODE='23505';
      END IF;
      UPDATE recruitment_private.hires h SET contract=x.id FROM attendance_private.pay_terms x,recruitment_private.offers o,attendance_private.pay_calendars cal
        WHERE h.site_id=s AND h.application=target AND h.contract IS NULL AND x.site_id=s AND x.employee_id=h.employee AND x.id=(d->>'contract')::uuid
          AND o.site_id=s AND o.application=target AND o.id=h.offer AND o.starts BETWEEN x.starts AND x.ends
          AND x.rate=o.rate AND x.rate_unit=o.unit AND cal.site_id=s AND cal.currency=o.currency;
      IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
    ELSE RAISE invalid_parameter_value; END IF;
    IF next_stage NOT IN ('Applied','Screening','Interview') THEN
      UPDATE recruitment_private.interviews SET cancelled=true WHERE site_id=s AND application=target AND starts>now() AND NOT cancelled;
    END IF;
    IF next_stage IN ('Rejected','Withdrawn') AND reason IS NULL THEN RAISE invalid_parameter_value; END IF;
    UPDATE recruitment_private.applications SET stage=next_stage,version=version+1,changed=now(),
      closed_reason=CASE WHEN next_stage IN ('Rejected','Withdrawn') THEN reason END WHERE site_id=s AND id=target;
  END IF;
  INSERT INTO recruitment_private.activity(site_id,target,actor,event) VALUES(s,target,auth.uid(),concat_ws(': ',op,coalesce(status,next_stage)));
  RETURN target;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA recruitment_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.recruitment_workspace(uuid,integer,text,text,uuid,text,uuid,text),public.recruitment_change(uuid,jsonb),public.recruitment_review(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_workspace(uuid,integer,text,text,uuid,text,uuid,text),public.recruitment_change(uuid,jsonb),public.recruitment_review(uuid,uuid) TO authenticated;

-- The owner reviews terms in the shared HR form. Validate the saved offer again
-- under the payroll lock so no orphan assignment survives a failed source link.
CREATE FUNCTION public.recruitment_assign_contract(p_site uuid,p_application uuid,p_version integer,p_employee uuid,p_terms jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE h recruitment_private.hires; o recruitment_private.offers; cal attendance_private.pay_calendars; result uuid; d jsonb:=p_terms;
BEGIN
  PERFORM recruitment_private.authorize(p_site);
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO STRICT h FROM recruitment_private.hires WHERE site_id=p_site AND application=p_application AND employee=p_employee FOR UPDATE;
  IF h.contract IS NOT NULL OR p_version IS NULL OR jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>8192 THEN RAISE invalid_parameter_value; END IF;
  SELECT * INTO STRICT o FROM recruitment_private.offers WHERE site_id=p_site AND application=p_application AND id=h.offer AND state='Accepted';
  cal:=attendance_private.ensure_calendar(p_site);
  IF o.currency IS DISTINCT FROM cal.currency OR o.rate IS DISTINCT FROM (d->>'rate')::numeric
    OR o.starts IS DISTINCT FROM (d->>'starts')::date OR o.unit IS DISTINCT FROM d->>'rate_unit' THEN RAISE invalid_parameter_value; END IF;
  result:=public.payroll_assign(p_site,h.employee,o.starts,(d->>'ends')::date,d->>'basis',o.rate,(d->>'multiplier')::numeric,
    (d->>'daily')::int,(d->>'weekly')::int,(d->>'daily_cap')::int,(d->>'weekly_cap')::int,(d->>'withholding')::numeric,
    (d->>'contribution')::numeric,d->>'reason',d->>'type',d->>'frequency',(d->>'pay_lag')::int,(d->>'attendance_required')::boolean,o.unit);
  PERFORM public.recruitment_change(p_site,jsonb_build_object('action','contract','contract',result,'id',p_application,'version',p_version));
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.recruitment_assign_contract(uuid,uuid,integer,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_assign_contract(uuid,uuid,integer,uuid,jsonb) TO authenticated;
COMMIT;