BEGIN;
SET LOCAL lock_timeout = '5s';

-- RPC-only tables. Replacing or disabling a printed sign retires its reference
-- but retains the exact geofence and timezone used for historical receipts.
CREATE TABLE public.attendance_sign_policies (
  site_id uuid NOT NULL, location_id uuid NOT NULL, version integer NOT NULL CHECK (version > 0),
  token uuid UNIQUE DEFAULT gen_random_uuid(), latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_m integer NOT NULL CHECK (radius_m BETWEEN 1 AND 2000),
  accuracy_m integer NOT NULL CHECK (accuracy_m BETWEEN 1 AND 200 AND accuracy_m <= radius_m),
  time_zone text NOT NULL, configured_by uuid NOT NULL, configured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_by uuid, revoked_at timestamptz,
  PRIMARY KEY (site_id,location_id,version),
  FOREIGN KEY (site_id,location_id) REFERENCES public.locations(site_id,id)
);
CREATE UNIQUE INDEX attendance_one_current_sign ON public.attendance_sign_policies(location_id) WHERE token IS NOT NULL;

CREATE TABLE public.attendance_punches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, employee_id uuid NOT NULL,
  location_id uuid NOT NULL, policy_version integer NOT NULL, time_zone text NOT NULL,
  request_id uuid NOT NULL, recorded_by uuid NOT NULL, recorded_at timestamptz NOT NULL,
  action text NOT NULL CHECK (action IN ('in','out')), channel text NOT NULL DEFAULT 'static_web' CHECK (channel='static_web'),
  presence_result text NOT NULL DEFAULT 'within_radius' CHECK (presence_result='within_radius'),
  UNIQUE (employee_id,request_id), UNIQUE (site_id,employee_id,location_id,id),
  FOREIGN KEY (site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY (site_id,location_id,policy_version) REFERENCES public.attendance_sign_policies(site_id,location_id,version)
);
CREATE INDEX attendance_employee_history ON public.attendance_punches(employee_id,recorded_at DESC);
CREATE INDEX attendance_branch_history ON public.attendance_punches(site_id,recorded_at);

CREATE TABLE public.attendance_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, employee_id uuid NOT NULL,
  location_id uuid NOT NULL, punch_id uuid, action text NOT NULL CHECK (action IN ('in','out')),
  original_at timestamptz, proposed_at timestamptz NOT NULL CHECK (isfinite(proposed_at)),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500), request_id uuid NOT NULL,
  requested_by uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by uuid, reviewed_at timestamptz, review_reason text,
  UNIQUE(employee_id,request_id),
  FOREIGN KEY (site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  FOREIGN KEY (site_id,location_id) REFERENCES public.locations(site_id,id),
  FOREIGN KEY (site_id,employee_id,location_id,punch_id) REFERENCES public.attendance_punches(site_id,employee_id,location_id,id)
);
CREATE UNIQUE INDEX attendance_correct_once ON public.attendance_corrections(punch_id) WHERE status IN ('pending','approved');
CREATE INDEX attendance_correction_history ON public.attendance_corrections(site_id,requested_at DESC);

ALTER TABLE public.attendance_sign_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_punches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_sign_policies,public.attendance_punches,public.attendance_corrections FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.attendance_configure_sign(p_site uuid,p_location uuid,p_lat float8,p_lon float8,p_radius integer,p_accuracy integer,p_zone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.attendance_sign_policies;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  PERFORM 1 FROM public.locations WHERE site_id=p_site AND id=p_location AND is_active FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT FROM pg_catalog.pg_timezone_names WHERE name=p_zone) THEN RAISE EXCEPTION 'Invalid location or timezone'; END IF;
  UPDATE public.attendance_sign_policies SET token=NULL,revoked_at=clock_timestamp(),revoked_by=auth.uid()
    WHERE location_id=p_location AND token IS NOT NULL;
  INSERT INTO public.attendance_sign_policies(site_id,location_id,version,latitude,longitude,radius_m,accuracy_m,time_zone,configured_by)
    SELECT p_site,p_location,coalesce(max(version),0)+1,p_lat,p_lon,p_radius,p_accuracy,p_zone,auth.uid()
      FROM public.attendance_sign_policies WHERE location_id=p_location RETURNING * INTO s;
  RETURN jsonb_build_object('token',s.token,'locationId',s.location_id,'version',s.version);
END $$;

CREATE FUNCTION public.attendance_revoke_sign(p_site uuid,p_location uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  PERFORM 1 FROM public.locations WHERE site_id=p_site AND id=p_location FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Location unavailable'; END IF;
  UPDATE public.attendance_sign_policies SET token=NULL,revoked_by=auth.uid(),revoked_at=clock_timestamp()
    WHERE site_id=p_site AND location_id=p_location AND token IS NOT NULL;
  RETURN true;
END $$;

CREATE FUNCTION public.attendance_get_sign(p_site uuid,p_location uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.attendance_sign_policies;
BEGIN
  IF auth.uid() IS NULL OR public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Access denied'; END IF;
  PERFORM 1 FROM public.locations l JOIN public.sites t ON t.id=l.site_id WHERE t.id=p_site AND l.id=p_location AND t.archived_at IS NULL AND l.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  SELECT * INTO s FROM public.attendance_sign_policies WHERE site_id=p_site AND location_id=p_location AND token IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('enabled',false); END IF;
  RETURN jsonb_build_object('enabled',true,'token',s.token,'locationId',s.location_id,'version',s.version,'latitude',s.latitude,'longitude',s.longitude,
    'radiusMeters',s.radius_m,'maxAccuracyMeters',s.accuracy_m,'timeZone',s.time_zone);
END $$;

-- Internal helper: approved missing/corrected times affect the open shift, but
-- never replace original receipts. No midnight reset and no implicit toggle.
CREATE FUNCTION public.attendance_last_event(p_employee uuid) RETURNS TABLE(action text, location_id uuid)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT ev.action,ev.location_id FROM (
    SELECT p.action,p.location_id,coalesce(c.proposed_at,p.recorded_at) at_time,p.id FROM public.attendance_punches p
    LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved' WHERE p.employee_id=p_employee
    UNION ALL SELECT c.action,c.location_id,c.proposed_at,c.id FROM public.attendance_corrections c
      WHERE c.employee_id=p_employee AND c.status='approved' AND c.punch_id IS NULL
  ) ev ORDER BY at_time DESC,id DESC LIMIT 1
$$;

CREATE FUNCTION public.attendance_resolve_scan(p_token uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.attendance_sign_policies; branch text; employee uuid; last_event record; next_action text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO STRICT s FROM public.attendance_sign_policies WHERE token=p_token;
  SELECT l.name INTO STRICT branch FROM public.locations l JOIN public.sites t ON t.id=l.site_id
    WHERE l.site_id=s.site_id AND l.id=s.location_id AND l.is_active AND t.archived_at IS NULL;
  SELECT e.id INTO employee FROM public.attendance_employees e JOIN public.attendance_employee_locations a ON a.site_id=e.site_id AND a.employee_id=e.id
    WHERE e.site_id=s.site_id AND a.location_id=s.location_id AND e.user_id=auth.uid() AND e.enrollment_state='active' AND e.employment_active;
  IF employee IS NOT NULL THEN
    SELECT * INTO last_event FROM public.attendance_last_event(employee);
    next_action := CASE WHEN last_event.action IS DISTINCT FROM 'in' THEN 'in' WHEN last_event.location_id=s.location_id THEN 'out' END;
  END IF;
  RETURN jsonb_build_object('siteId',s.site_id,'locationId',s.location_id,'branchName',branch,'timeZone',s.time_zone,'version',s.version,
    'radiusMeters',s.radius_m,'maxAccuracyMeters',s.accuracy_m,'eligible',employee IS NOT NULL,'nextAction',next_action);
END $$;

CREATE FUNCTION public.attendance_punch_receipt(p public.attendance_punches) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',p.id,'siteId',p.site_id,'employeeId',p.employee_id,'locationId',p.location_id,'action',p.action,
    'recordedAt',p.recorded_at,'timeZone',p.time_zone,'version',p.policy_version,'status','confirmed')
$$;

CREATE FUNCTION public.attendance_confirm_punch(p_token uuid,p_version integer,p_action text,p_request uuid,p_lat float8,p_lon float8,p_accuracy float8,p_captured timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.attendance_sign_policies; employee uuid; prev record; receipt public.attendance_punches; stamp timestamptz; h float8;
BEGIN
  IF auth.uid() IS NULL OR p_action IS NULL OR p_action NOT IN ('in','out') OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid operation'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE serialization_failure; END IF;
  PERFORM 1 FROM public.sites t JOIN public.attendance_sign_policies ps ON ps.site_id=t.id
    WHERE ps.token=p_token AND t.archived_at IS NULL FOR SHARE OF t;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign unavailable'; END IF;
  -- Consistent lock order with configuration: location, policy, employee, assignment.
  PERFORM 1 FROM public.locations l JOIN public.attendance_sign_policies s1 ON s1.location_id=l.id AND s1.site_id=l.site_id
    WHERE s1.token=p_token AND l.is_active FOR SHARE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign unavailable'; END IF;
  SELECT * INTO STRICT s FROM public.attendance_sign_policies WHERE token=p_token AND version=p_version FOR SHARE;
  SELECT e.id INTO STRICT employee FROM public.attendance_employees e WHERE e.site_id=s.site_id AND e.user_id=auth.uid()
    AND e.employment_active AND e.enrollment_state='active' FOR UPDATE;
  PERFORM 1 FROM public.attendance_employee_locations WHERE site_id=s.site_id AND employee_id=employee AND location_id=s.location_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  SELECT * INTO receipt FROM public.attendance_punches WHERE employee_id=employee AND request_id=p_request;
  IF FOUND THEN
    IF receipt.action<>p_action OR receipt.location_id<>s.location_id OR receipt.policy_version<>s.version OR receipt.recorded_by<>auth.uid() THEN RAISE EXCEPTION 'Request conflicts'; END IF;
    RETURN public.attendance_punch_receipt(receipt);
  END IF;
  stamp := clock_timestamp();
  IF p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lon IS NULL OR p_lon NOT BETWEEN -180 AND 180
    OR p_accuracy IS NULL OR NOT (p_accuracy > 0 AND p_accuracy <= s.accuracy_m) OR p_captured IS NULL
    OR p_captured NOT BETWEEN stamp-interval '60 seconds' AND stamp THEN RAISE EXCEPTION 'Current location required'; END IF;
  h := sin(radians(p_lat-s.latitude)/2)^2 + cos(radians(s.latitude))*cos(radians(p_lat))*sin(radians(p_lon-s.longitude)/2)^2;
  IF 12742000*asin(sqrt(least(1,greatest(0,h)))) + p_accuracy > s.radius_m THEN RAISE EXCEPTION 'Outside branch radius'; END IF;
  SELECT * INTO prev FROM public.attendance_last_event(employee);
  IF (p_action='in' AND prev.action='in') OR (p_action='out' AND (prev.action IS DISTINCT FROM 'in' OR prev.location_id<>s.location_id)) THEN
    RAISE EXCEPTION 'Shift changed or wrong checkout branch'; END IF;
  INSERT INTO public.attendance_punches(site_id,employee_id,location_id,policy_version,time_zone,request_id,recorded_by,recorded_at,action)
    VALUES(s.site_id,employee,s.location_id,s.version,s.time_zone,p_request,auth.uid(),stamp,p_action) RETURNING * INTO receipt;
  RETURN public.attendance_punch_receipt(receipt);
END $$;

CREATE FUNCTION public.attendance_my_receipts(p_site uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(public.attendance_punch_receipt(q) ORDER BY q.recorded_at DESC),'[]') FROM
    (SELECT p.* FROM public.attendance_punches p JOIN public.attendance_employees e ON e.site_id=p.site_id AND e.id=p.employee_id
      WHERE e.user_id=auth.uid() AND p.recorded_by=auth.uid() AND p.site_id=p_site ORDER BY p.recorded_at DESC LIMIT 100) q);
END $$;

CREATE FUNCTION public.attendance_list_punches(p_site uuid,p_location uuid,p_from timestamptz,p_to timestamptz) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.attendance_is_admin(p_site) IS NOT TRUE THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<=p_from OR p_to-p_from>interval '31 days' THEN RAISE EXCEPTION 'Invalid date range'; END IF;
  SELECT coalesce(jsonb_agg(public.attendance_punch_receipt(q) ORDER BY q.recorded_at),'[]') INTO result FROM
    (SELECT p.* FROM public.attendance_punches p WHERE site_id=p_site AND (p_location IS NULL OR location_id=p_location)
      AND recorded_at>=p_from AND recorded_at<p_to ORDER BY recorded_at LIMIT 2001) q;
  IF jsonb_array_length(result)>2000 THEN RAISE EXCEPTION 'Narrow date range'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.attendance_correction_receipt(c public.attendance_corrections) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',c.id,'siteId',c.site_id,'employeeId',c.employee_id,'locationId',c.location_id,'punchId',c.punch_id,
    'action',c.action,'originalAt',c.original_at,'proposedAt',c.proposed_at,'reason',c.reason,'requestedAt',c.requested_at,
    'status',c.status,'reviewReason',c.review_reason,'reviewedAt',c.reviewed_at)
$$;

CREATE FUNCTION public.attendance_request_correction(p_site uuid,p_location uuid,p_punch uuid,p_action text,p_proposed timestamptz,p_reason text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE employee uuid; original timestamptz; c public.attendance_corrections;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM 1 FROM public.sites WHERE id=p_site AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Site unavailable'; END IF;
  SELECT id INTO STRICT employee FROM public.attendance_employees WHERE site_id=p_site AND user_id=auth.uid()
    AND employment_active AND enrollment_state='active' FOR UPDATE;
  SELECT * INTO c FROM public.attendance_corrections WHERE employee_id=employee AND request_id=p_request;
  IF FOUND THEN
    IF (c.requested_by,c.location_id,c.punch_id,c.action,c.proposed_at,c.reason) IS DISTINCT FROM
       (auth.uid(),p_location,p_punch,p_action,p_proposed,trim(p_reason)) THEN RAISE EXCEPTION 'Request conflicts'; END IF;
    RETURN public.attendance_correction_receipt(c);
  END IF;
  IF p_proposed>clock_timestamp() THEN RAISE EXCEPTION 'Time is in future'; END IF;
  IF p_punch IS NULL THEN
    PERFORM 1 FROM public.attendance_employee_locations a JOIN public.locations l ON (l.site_id,l.id)=(a.site_id,a.location_id)
      WHERE a.site_id=p_site AND a.employee_id=employee AND a.location_id=p_location AND l.is_active FOR SHARE OF a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  ELSE
    SELECT recorded_at INTO STRICT original FROM public.attendance_punches WHERE site_id=p_site AND employee_id=employee
      AND recorded_by=auth.uid() AND location_id=p_location AND id=p_punch AND action=p_action;
  END IF;
  INSERT INTO public.attendance_corrections(site_id,employee_id,location_id,punch_id,action,original_at,proposed_at,reason,request_id,requested_by)
    VALUES(p_site,employee,p_location,p_punch,p_action,original,p_proposed,trim(p_reason),p_request,auth.uid()) RETURNING * INTO c;
  RETURN public.attendance_correction_receipt(c);
END $$;

CREATE FUNCTION public.attendance_review_correction(p_site uuid,p_correction uuid,p_decision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.attendance_corrections; employee uuid;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  -- Same employee lock as punch and request. A re-linked personal account
  -- cannot approve its own adjustment either.
  SELECT e.id INTO STRICT employee FROM public.attendance_employees e JOIN public.attendance_corrections c1 ON c1.employee_id=e.id AND c1.site_id=e.site_id
    WHERE c1.id=p_correction AND e.site_id=p_site AND e.user_id IS DISTINCT FROM auth.uid() FOR UPDATE OF e;
  SELECT * INTO STRICT c FROM public.attendance_corrections WHERE id=p_correction AND requested_by<>auth.uid() FOR UPDATE;
  IF c.status<>'pending' THEN
    IF (c.status,c.reviewed_by,c.review_reason) IS DISTINCT FROM (p_decision,auth.uid(),trim(p_reason)) THEN RAISE EXCEPTION 'Already reviewed'; END IF;
    RETURN public.attendance_correction_receipt(c);
  END IF;
  UPDATE public.attendance_corrections SET status=p_decision,reviewed_by=auth.uid(),reviewed_at=clock_timestamp(),review_reason=trim(p_reason)
    WHERE id=p_correction RETURNING * INTO c;
  RETURN public.attendance_correction_receipt(c);
END $$;

CREATE FUNCTION public.attendance_list_corrections(p_site uuid,p_scope text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_scope IS NULL OR p_scope NOT IN ('admin','personal') OR (p_scope='admin' AND public.attendance_is_admin(p_site) IS NOT TRUE) THEN RAISE EXCEPTION 'Access denied'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(public.attendance_correction_receipt(q) ORDER BY (q.status='pending') DESC,q.requested_at DESC),'[]') FROM
    (SELECT c.* FROM public.attendance_corrections c JOIN public.attendance_employees e ON e.id=c.employee_id AND e.site_id=c.site_id
      WHERE c.site_id=p_site AND (p_scope='admin' OR (c.requested_by=auth.uid() AND e.user_id=auth.uid()))
      ORDER BY (c.status='pending') DESC,c.requested_at DESC LIMIT 200) q);
END $$;

-- Never rely on a deployment's default routine privileges, including those
-- for helpers accepting composite rows. Only the RPCs below are callable.
REVOKE ALL ON FUNCTION public.attendance_last_event(uuid),public.attendance_punch_receipt(public.attendance_punches),
  public.attendance_correction_receipt(public.attendance_corrections) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.attendance_configure_sign(uuid,uuid,float8,float8,integer,integer,text),public.attendance_revoke_sign(uuid,uuid),
  public.attendance_get_sign(uuid,uuid),
  public.attendance_resolve_scan(uuid),public.attendance_confirm_punch(uuid,integer,text,uuid,float8,float8,float8,timestamptz),
  public.attendance_my_receipts(uuid),public.attendance_list_punches(uuid,uuid,timestamptz,timestamptz),
  public.attendance_request_correction(uuid,uuid,uuid,text,timestamptz,text,uuid),public.attendance_review_correction(uuid,uuid,text,text),
  public.attendance_list_corrections(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_configure_sign(uuid,uuid,float8,float8,integer,integer,text),public.attendance_revoke_sign(uuid,uuid),
  public.attendance_get_sign(uuid,uuid),
  public.attendance_resolve_scan(uuid),public.attendance_confirm_punch(uuid,integer,text,uuid,float8,float8,float8,timestamptz),
  public.attendance_my_receipts(uuid),public.attendance_list_punches(uuid,uuid,timestamptz,timestamptz),
  public.attendance_request_correction(uuid,uuid,uuid,text,timestamptz,text,uuid),public.attendance_review_correction(uuid,uuid,text,text),
  public.attendance_list_corrections(uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;