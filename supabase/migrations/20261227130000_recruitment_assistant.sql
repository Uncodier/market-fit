BEGIN;
SET LOCAL lock_timeout='5s';
-- Dedicated delegated-user projection. Do not use the roster import or payroll bridge.
CREATE FUNCTION public.recruitment_assistant(p_site uuid,p_instance uuid,p_action uuid,p_proof text,p_tool text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' SET timezone='UTC' AS $$
DECLARE admitted timestamptz; op text:=p_input->>'action'; n bigint; result jsonb;
  selected text:=p_input->>'opening'; dept_filter text:=p_input->>'department'; branch_name text:=p_input->>'branch'; ids uuid[];
  horizon integer:=coalesce((p_input->>'days')::integer,7);
BEGIN
  PERFORM recruitment_private.authorize(p_site);
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
    OR p_proof IS NULL OR p_proof !~ '^[a-f0-9]{64}$' OR current_setting('transaction_isolation')<>'read committed'
    OR public.site_user_has_effective_access(p_site,auth.uid()) IS NOT TRUE
    OR (public.read_workspace_screen_scope(p_site)->'blocked_screens' ?| ARRAY['recruitment','aiWorkspace','robots']) IS DISTINCT FROM false
    THEN RAISE insufficient_privilege; END IF;
  SELECT l.created_at INTO STRICT admitted FROM public.instance_logs l JOIN public.remote_instances r
    ON (r.id,r.site_id,r.user_id)=(p_instance,p_site,auth.uid()) AND r.is_archived IS FALSE
    WHERE (l.id,l.site_id,l.instance_id,l.user_id)=(p_action,p_site,p_instance,auth.uid()) AND l.log_type='user_action' AND l.trusted_user_action IS TRUE
      AND l.details->>'status'='running' AND l.details->>'prompt_source'='assistant_route' AND l.details->>'execution_mode'='direct'
      AND l.details->>'assistant_owner_hash'=encode(sha256(convert_to(p_proof,'UTF8')),'hex')
      AND l.details->>'instance_node_id' IS NULL AND l.details->'lead_bulk_user_session'='true'::jsonb
      AND l.details @> '{"assistant_recovery":{"respawnCount":0,"inFlight":true,"execution":{"callerSource":"interactive","catalogUserSession":true,"executionMode":"direct"}}}'
      AND NOT ((l.details->'assistant_recovery') ?| ARRAY['lease_token','conversationOnly'])
      AND NOT ((l.details#>'{assistant_recovery,execution}') ? 'instanceNodeId')
      AND coalesce(l.details#>'{assistant_recovery,execution,expectedResultsAmount}','1'::jsonb)='1' FOR SHARE OF r,l;
  PERFORM screen_turn_private.require_native_head(p_instance,p_action,admitted,false);
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_input-ARRAY['action','opening','department','branch','days']<>'{}'
    OR op IS NULL OR octet_length(p_input::text)>1024 OR horizon NOT BETWEEN 1 AND 90
    OR (p_input?'days' AND op NOT IN ('expiring','upcoming'))
    OR (p_tool='hr_candidates' AND p_input<>jsonb_build_object('action',op))
    OR (p_input?'opening' AND (selected IS NULL OR selected !~ '^[a-z0-9][a-z0-9-]{1,62}$'))
    OR (p_input?'department' AND (dept_filter IS NULL OR length(trim(dept_filter)) NOT BETWEEN 1 AND 120))
    OR (p_input?'branch' AND (branch_name IS NULL OR length(trim(branch_name)) NOT BETWEEN 1 AND 120)) THEN RAISE invalid_parameter_value; END IF;
  SELECT array_agg(j.id) INTO ids FROM recruitment_private.openings j JOIN public.locations l ON (l.site_id,l.id)=(p_site,j.branch)
    WHERE j.site_id=p_site AND (selected IS NULL OR j.slug=selected) AND (dept_filter IS NULL OR lower(j.department)=lower(dept_filter))
      AND (branch_name IS NULL OR lower(l.name)=lower(branch_name));
  IF p_tool='hr_jobs' AND op='list' THEN
    SELECT count(*) INTO n FROM recruitment_private.openings WHERE site_id=p_site AND id=ANY(ids) AND state='Open';
  ELSIF p_tool='hr_applications' AND op='stage_counts' THEN
    SELECT jsonb_object_agg(stage,CASE WHEN amount>=5 THEN amount END) INTO result FROM (
      SELECT stage,count(*) amount FROM recruitment_private.applications WHERE site_id=p_site AND job=ANY(ids) GROUP BY stage
    ) q;
    RETURN '{"Applied":null,"Screening":null,"Interview":null,"Offer":null,"Hired":null,"Rejected":null,"Withdrawn":null,"Declined":null}'::jsonb || coalesce(result,'{}');
  ELSIF p_tool='hr_applications' AND op='overdue' THEN
    SELECT count(*) INTO n FROM recruitment_private.applications WHERE site_id=p_site AND job=ANY(ids) AND stage='Applied' AND created<now()-interval '48 hours';
  ELSIF p_tool='hr_candidates' AND op='pool_counts' THEN
    SELECT count(*) INTO n FROM recruitment_private.talent_pool a JOIN recruitment_private.candidates c ON (c.site_id,c.id)=(a.site_id,a.candidate)
      WHERE a.site_id=p_site AND c.consent;
  ELSIF p_tool='hr_interviews' AND op IN ('upcoming','feedback_due') THEN
    SELECT count(*) INTO n FROM recruitment_private.interviews i JOIN recruitment_private.applications a ON (a.site_id,a.id)=(i.site_id,i.application)
      WHERE i.site_id=p_site AND a.job=ANY(ids) AND a.stage='Interview' AND NOT i.cancelled AND CASE WHEN op='upcoming' THEN i.starts BETWEEN now() AND now()+make_interval(days=>horizon)
        ELSE i.ends<=now() AND i.rating IS NULL END;
  ELSIF p_tool='hr_offers' AND op IN ('expiring','handoff_pending') THEN
    SELECT count(*) INTO n FROM recruitment_private.offers o JOIN recruitment_private.applications a ON (a.site_id,a.id)=(o.site_id,o.application)
      WHERE o.site_id=p_site AND a.job=ANY(ids) AND a.stage='Offer' AND CASE WHEN op='expiring' THEN o.state='Sent' AND o.expires BETWEEN current_date AND current_date+horizon
        ELSE o.state='Accepted' END;
  ELSE RAISE invalid_parameter_value; END IF;
  RETURN jsonb_build_object('count',CASE WHEN n>=5 THEN n END);
END $$;
REVOKE ALL ON FUNCTION public.recruitment_assistant(uuid,uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_assistant(uuid,uuid,uuid,text,text,jsonb) TO authenticated;
COMMIT;