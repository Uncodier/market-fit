BEGIN;
SET LOCAL lock_timeout='5s';

-- Manual evidence must never impersonate a sign scan or an authorized remote checkout.
ALTER TABLE public.attendance_punches
  ALTER COLUMN policy_version DROP NOT NULL,
  ADD COLUMN manual_reason text,
  ADD COLUMN manual_created_at timestamptz,
  DROP CONSTRAINT attendance_punches_check1,
  ADD CONSTRAINT attendance_punches_channel_evidence CHECK (
    (channel='manual' AND presence_result='not_collected' AND policy_version IS NULL
      AND scan_location_id IS NULL AND workforce_rule_id IS NULL AND opening_id IS NULL
      AND previous_event_id IS NULL AND NOT opened_at_base
      AND manual_reason IS NOT NULL AND length(btrim(manual_reason)) BETWEEN 1 AND 500
      AND manual_created_at IS NOT NULL)
    OR (policy_version IS NOT NULL AND manual_reason IS NULL AND manual_created_at IS NULL AND (
      (channel='static_web' AND presence_result='within_radius' AND
        (scan_location_id IS NULL OR scan_location_id=location_id OR (opening_id IS NOT NULL AND workforce_rule_id IS NOT NULL AND action='out')))
      OR (channel='remote_web' AND presence_result='remote_authorized' AND scan_location_id IS NULL
        AND opening_id IS NOT NULL AND workforce_rule_id IS NOT NULL AND action='out'))));

-- Backdated punches can also change an approved day adjacent to the new timestamp.
CREATE TRIGGER check_manual_closed_time AFTER INSERT ON public.attendance_punches
  FOR EACH ROW WHEN (NEW.channel='manual') EXECUTE FUNCTION attendance_private.check_closed_time();

CREATE FUNCTION attendance_private.manual_frozen_evidence(s uuid,e uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.start_at,t.start_source_id),'[]')
  FROM attendance_private.time_rows(s,e) t WHERE EXISTS (
    SELECT FROM attendance_private.closed_weeks w WHERE w.site_id=s
      AND t.start_at<w.hi AND (t.start_at>=w.lo OR t.end_at>w.lo))
$$;
REVOKE ALL ON FUNCTION attendance_private.manual_frozen_evidence(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.attendance_create_manual_punch(p_site uuid,p_employee uuid,p_location uuid,
  p_action text,p_at timestamptz,p_reason text,p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE emp public.attendance_employees; existing public.attendance_punches; neighbors record;
  branch_zone text; frozen jsonb; result uuid;
BEGIN
  PERFORM attendance_private.lock_site(p_site,true);
  IF p_action IS NULL OR p_action NOT IN ('in','out') OR p_at IS NULL OR NOT isfinite(p_at)
    OR p_at>statement_timestamp() OR p_at<'0001-01-01 UTC'::timestamptz OR p_request IS NULL
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid manual attendance';
  END IF;
  SELECT * INTO STRICT emp FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee
    AND user_id IS DISTINCT FROM auth.uid() FOR UPDATE;
  SELECT * INTO existing FROM public.attendance_punches WHERE employee_id=emp.id AND request_id=p_request;
  IF FOUND THEN
    IF (existing.channel,existing.recorded_by,existing.location_id,existing.action,existing.recorded_at,existing.manual_reason)
      IS DISTINCT FROM ('manual'::text,auth.uid(),p_location,p_action,p_at,btrim(p_reason)) THEN
      RAISE EXCEPTION 'Request conflicts';
    END IF;
    RETURN existing.id;
  END IF;
  IF NOT emp.employment_active THEN RAISE EXCEPTION 'Employee unavailable'; END IF;
  PERFORM 1 FROM public.locations WHERE site_id=p_site AND id=p_location AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Branch unavailable'; END IF;
  SELECT time_zone INTO branch_zone FROM public.attendance_sign_policies WHERE site_id=p_site
    AND location_id=p_location AND configured_at<=p_at ORDER BY version DESC LIMIT 1;

  WITH events AS MATERIALIZED (
    SELECT p.id,p.action,p.location_id,coalesce(c.proposed_at,p.recorded_at) AS at_time
      FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved'
      WHERE p.site_id=p_site AND p.employee_id=emp.id
    UNION ALL
    SELECT c.id,c.action,c.location_id,c.proposed_at FROM public.attendance_corrections c
      WHERE c.site_id=p_site AND c.employee_id=emp.id AND c.status='approved' AND c.punch_id IS NULL
  ) SELECT p.at_time AS prior_at,p.action AS prior_action,p.location_id AS prior_location,
    n.action AS next_action,n.location_id AS next_location INTO neighbors
  FROM (VALUES (1)) seed(i)
  LEFT JOIN LATERAL (SELECT v.* FROM events v WHERE v.at_time<=p_at ORDER BY v.at_time DESC,v.id DESC LIMIT 1) p ON true
  LEFT JOIN LATERAL (SELECT v.* FROM events v WHERE v.at_time>p_at ORDER BY v.at_time,v.id LIMIT 1) n ON true;
  IF neighbors.prior_at=p_at OR (p_action='out' AND (neighbors.prior_action IS DISTINCT FROM 'in' OR neighbors.prior_location IS DISTINCT FROM p_location))
    OR EXISTS (SELECT FROM attendance_private.time_rows(p_site,emp.id) t WHERE t.issue IS NULL AND t.start_at<p_at AND p_at<t.end_at)
    OR (p_action='out' AND neighbors.next_action='out')
    OR (p_action='in' AND (neighbors.prior_action='in' OR neighbors.next_action='in'
      OR (neighbors.next_action='out' AND neighbors.next_location IS DISTINCT FROM p_location))) THEN
    RAISE EXCEPTION 'Conflicting attendance evidence';
  END IF;

  IF EXISTS (SELECT FROM attendance_private.closed_weeks w WHERE w.site_id=p_site AND p_at>=w.lo AND p_at<w.hi) THEN
    RAISE EXCEPTION 'Payroll week is closed';
  END IF;
  frozen:=attendance_private.manual_frozen_evidence(p_site,emp.id);
  INSERT INTO public.attendance_punches(site_id,employee_id,location_id,time_zone,request_id,recorded_by,
    recorded_at,action,channel,presence_result,manual_reason,manual_created_at)
  VALUES(p_site,emp.id,p_location,coalesce(branch_zone,'UTC'),p_request,auth.uid(),p_at,p_action,
    'manual','not_collected',btrim(p_reason),clock_timestamp()) RETURNING id INTO result;
  IF frozen IS DISTINCT FROM attendance_private.manual_frozen_evidence(p_site,emp.id) THEN
    RAISE EXCEPTION 'Punch conflicts with closed payroll';
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.attendance_create_manual_punch(uuid,uuid,uuid,text,timestamptz,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_create_manual_punch(uuid,uuid,uuid,text,timestamptz,text,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;