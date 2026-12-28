BEGIN;
SET LOCAL lock_timeout='5s';

-- Only verify the protected turn here. All business reads below run as the
-- authenticated actor under the exact same RLS as the Contracts collection.
CREATE FUNCTION sales_contract_private.live_turn(s uuid,i uuid,a uuid,proof text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE admitted timestamptz;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
    OR proof IS NULL OR proof !~ '^[0-9a-f]{64}$' OR current_setting('transaction_isolation')<>'read committed' THEN RETURN false; END IF;
  SELECT l.created_at INTO admitted FROM public.instance_logs l
    JOIN public.remote_instances r ON (r.id,r.site_id,r.user_id)=(i,s,auth.uid()) AND NOT r.is_archived
    WHERE (l.id,l.site_id,l.instance_id,l.user_id)=(a,s,i,auth.uid()) AND l.log_type='user_action' AND l.trusted_user_action IS TRUE
      AND l.details->>'prompt_source'='assistant_route' AND l.details->>'status'='running'
      AND l.details->>'instance_node_id' IS NULL AND l.details->'lead_bulk_user_session'='true'::jsonb
      AND l.details->>'execution_mode'='direct' AND l.details->>'assistant_owner_hash'=encode(sha256(convert_to(proof,'UTF8')),'hex')
      AND l.details @> '{"assistant_recovery":{"respawnCount":0,"inFlight":true,"execution":{"callerSource":"interactive","catalogUserSession":true,"executionMode":"direct"}}}'
      AND NOT ((l.details->'assistant_recovery') ?| ARRAY['lease_token','conversationOnly'])
      AND NOT ((l.details#>'{assistant_recovery,execution}') ? 'instanceNodeId')
      AND coalesce(l.details#>'{assistant_recovery,execution,expectedResultsAmount}','1'::jsonb)='1'::jsonb;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM screen_turn_private.require_native_head(i,a,admitted,false);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.live_turn(uuid,uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION sales_contract_private.live_turn(uuid,uuid,uuid,text) TO authenticated;

CREATE FUNCTION public.sales_contract_assistant(p_site uuid,p_instance uuid,p_action uuid,p_proof text,p_tool text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  op text:=p_input->>'action'; target uuid; from_day date; to_day date; skip int:=0; previous int;
  c public.sales_contracts; old_body text; result jsonb;
BEGIN
  IF public.sales_contract_access(p_site) IS NOT TRUE OR (public.read_workspace_screen_scope(p_site)->'blocked_screens'
      ?| ARRAY['aiWorkspace','robots']) IS DISTINCT FROM false OR
      sales_contract_private.live_turn(p_site,p_instance,p_action,p_proof) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>1024 OR op IS NULL THEN RAISE invalid_parameter_value; END IF;
  IF p_tool='sales_contracts' THEN
    IF op='get' THEN
      target:=(p_input->>'id')::uuid;
      IF target IS NULL OR p_input-ARRAY['action','id']<>'{}' THEN RAISE invalid_parameter_value; END IF;
    ELSIF op='renewals_due' THEN
      from_day:=(p_input->>'from')::date; to_day:=(p_input->>'to')::date;
      IF from_day IS NULL OR to_day IS NULL OR to_day-from_day NOT BETWEEN 0 AND 90
        OR p_input-ARRAY['action','from','to']<>'{}' THEN RAISE invalid_parameter_value; END IF;
    ELSIF op='list' THEN
      skip:=coalesce((p_input->>'offset')::int,0);
      IF skip NOT BETWEEN 0 AND 10000 OR p_input->>'status' NOT IN ('draft','review')
        OR p_input-ARRAY['action','status','offset']<>'{}' THEN RAISE invalid_parameter_value; END IF;
    ELSE RAISE invalid_parameter_value; END IF;
    WITH page AS (SELECT id,revision,status,renewal,quotation_id IS NOT NULL has_quote,subscription_id IS NOT NULL has_subscription,
      row_number() OVER (ORDER BY renewal,id) AS n FROM public.sales_contracts WHERE site_id=p_site AND (target IS NULL OR id=target)
      AND (from_day IS NULL OR renewal BETWEEN from_day AND to_day) AND (p_input->>'status' IS NULL OR status=p_input->>'status')
      ORDER BY renewal,id LIMIT 21 OFFSET skip)
    SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(p)-'n' ORDER BY n) FILTER (WHERE n<=skip+20),'[]'),'more',count(*)>20)
      INTO result FROM page p;
    RETURN result;
  END IF;
  IF p_tool='sales_contract_draft' AND op='preview' THEN
    target:=(p_input->>'quotation_id')::uuid;
    IF p_input-ARRAY['action','quotation_id']<>'{}' OR NOT EXISTS(SELECT FROM public.quotations WHERE site_id=p_site
      AND id=target AND purpose='sales' AND status='accepted' AND lead_id IS NOT NULL AND (valid_until IS NULL OR valid_until>now()))
      THEN RAISE insufficient_privilege; END IF;
    RETURN jsonb_build_object('path','/contracts/new?quote='||target,'saved',false);
  END IF;
  IF p_input-ARRAY['action','id','revision']<>'{}' AND NOT (p_tool='sales_contract_review' AND op='compare'
    AND p_input-ARRAY['action','id','revision','previous']='{}') THEN RAISE invalid_parameter_value; END IF;
  SELECT * INTO c FROM public.sales_contracts WHERE site_id=p_site AND id=(p_input->>'id')::uuid AND revision=(p_input->>'revision')::int;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF p_tool='sales_contract_draft' AND op='propose_revision' AND c.status='draft' THEN
    RETURN jsonb_build_object('path','/contracts/'||c.id,'saved',false);
  ELSIF p_tool='sales_contract_review' AND op IN ('summarize','check','compare') THEN
    result:=jsonb_build_object('revision',c.revision,'characters',length(c.body),'unresolved',c.body LIKE '%{{%','recipients',cardinality(c.recipients));
    IF op='compare' THEN
      previous:=(p_input->>'previous')::int;
      SELECT snapshot->>'body' INTO old_body FROM public.sales_contract_versions
        WHERE site_id=p_site AND contract_id=c.id AND revision=previous AND revision<c.revision;
      IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
      result:=result||jsonb_build_object('changed',c.body IS DISTINCT FROM old_body);
    END IF;
    RETURN result;
  ELSIF p_tool='sales_contract_billing' AND op='status' THEN
    SELECT jsonb_build_object('linked',c.subscription_id IS NOT NULL,'issued',count(*),
      'outstanding',count(*) FILTER (WHERE amount_due>0),'currency',CASE WHEN count(DISTINCT currency)=1 AND count(currency)=count(*) THEN min(currency) END)
      INTO result FROM public.sales WHERE site_id=p_site AND subscription_id=c.subscription_id AND lead_id=c.lead_id AND status NOT IN ('cancelled','refunded');
    RETURN result;
  END IF;
  RAISE invalid_parameter_value;
END $$;
REVOKE ALL ON FUNCTION public.sales_contract_assistant(uuid,uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.sales_contract_assistant(uuid,uuid,uuid,text,text,jsonb) TO authenticated;
COMMIT;