BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION public.contract_recipient(p_key text,p_token text,p_op text,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e sales_contract_private.envelopes; p sales_contract_private.parties; at_time timestamptz; f jsonb;
  credential bytea:=sales_contract_private.hash(p_token); challenge boolean:=p_op IN ('challenge','verify');
  field_count int; outcome text; payload jsonb;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32,64}$' OR octet_length(p_data::text)>180000 THEN RAISE insufficient_privilege; END IF;
  -- Always lock parent first. Resolve and check the current credential again after waiting.
  SELECT * INTO STRICT e FROM sales_contract_private.envelopes WHERE id=(SELECT envelope FROM sales_contract_private.parties
    WHERE (challenge AND token_hash=credential) OR (NOT challenge AND session_hash=credential)) FOR UPDATE;
  SELECT * INTO STRICT p FROM sales_contract_private.parties WHERE envelope=e.id AND
    ((challenge AND token_hash=credential) OR (NOT challenge AND session_hash=credential)) FOR UPDATE;
  at_time:=clock_timestamp();
  IF NOT EXISTS(SELECT FROM public.sites WHERE id=e.site_id AND archived_at IS NULL) OR
    NOT (sales_contract_private.eligible(e,p) OR (e.state IN ('sent','waiting') AND e.expires>at_time AND p.accepted_at IS NOT NULL AND NOT challenge))
    OR (challenge AND coalesce(p.valid_until<=at_time,true)) OR (NOT challenge AND coalesce(p.session_until<=at_time,true))
    THEN RAISE insufficient_privilege; END IF;
  IF p_op='challenge' THEN
    IF p.last_code>at_time-interval '1 minute' OR p.sent_codes>=6 OR (p_data->>'code' ~ '^[0-9]{8}$') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
    UPDATE sales_contract_private.parties SET code_hash=sales_contract_private.hash(p_token||(p_data->>'code')),
      code_until=at_time+interval '10 minutes',attempts=0,sent_codes=sent_codes+1,last_code=at_time WHERE id=p.id;
    RETURN jsonb_build_object('to',p.email);
  ELSIF p_op='verify' THEN
    IF p.code_hash IS NULL OR p.attempts>=5 OR p.code_until<=at_time OR (p_data->>'session' ~ '^[A-Za-z0-9_-]{32,64}$') IS NOT TRUE
      THEN RAISE insufficient_privilege; END IF;
    IF p.code_hash IS DISTINCT FROM sales_contract_private.hash(p_token||(p_data->>'code')) THEN
      UPDATE sales_contract_private.parties SET attempts=attempts+1 WHERE id=p.id;
      RETURN jsonb_build_object('verified',false);
    END IF;
    UPDATE sales_contract_private.parties SET verified_at=at_time,code_hash=NULL,session_hash=sales_contract_private.hash(p_data->>'session'),
      session_until=at_time+interval '30 minutes' WHERE id=p.id;
    INSERT INTO sales_contract_private.events(envelope,event,party) VALUES(e.id,'verified',p.position);
    RETURN jsonb_build_object('verified',true);
  ELSIF p_op='read' THEN
    RETURN jsonb_build_object('title',e.title,'state',e.state,'name',p.name,'role',p.role,'fields',p.fields,'digest',e.digest,
      'consent',e.consent,'accepted',p.accepted_at IS NOT NULL,'payer',coalesce((e.plan->>'payer')::int=p.position,false),
      'document',encode(e.document,'base64'),'final',e.final_pdf IS NOT NULL,'expires',e.expires);
  ELSIF p_op='download' AND e.state='signed' AND e.final_pdf IS NOT NULL THEN RETURN to_jsonb(encode(e.final_pdf,'base64'));
  END IF;
  IF e.state NOT IN ('sent','waiting') OR p.accepted_at IS NOT NULL OR p.role NOT IN ('approver','signer') OR
    p_data->>'digest' IS DISTINCT FROM e.digest THEN RAISE insufficient_privilege; END IF;
  IF p_op IN ('declined','changes') THEN
    UPDATE sales_contract_private.envelopes SET state=p_op WHERE id=e.id;
    INSERT INTO sales_contract_private.events(envelope,event,party,note) VALUES(e.id,p_op,p.position,left(p_data->>'note',500));
    RETURN jsonb_build_object('state',p_op,'id',e.id);
  END IF;
  IF p_op IS DISTINCT FROM 'accept' OR p_data->'consent' IS DISTINCT FROM 'true'::jsonb OR
     jsonb_typeof(p_data->'answers') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'answers')<>jsonb_array_length(p.fields)
     THEN RAISE invalid_parameter_value; END IF;
  field_count:=0; payload:='[]';
  FOR f IN SELECT * FROM jsonb_array_elements(p.fields) LOOP
    IF f->>'type'='date' THEN payload:=payload||jsonb_build_array((at_time AT TIME ZONE 'UTC')::date);
    ELSE
      IF jsonb_typeof(p_data->'answers'->field_count) IS DISTINCT FROM 'string' OR
         length(btrim(p_data->'answers'->>field_count)) NOT BETWEEN 1 AND 150000 OR
         (f->>'type'='checkbox' AND p_data->'answers'->>field_count<>'Yes') THEN RAISE invalid_parameter_value; END IF;
      payload:=payload||jsonb_build_array(p_data->'answers'->>field_count);
    END IF;
    field_count:=field_count+1;
  END LOOP;
  UPDATE sales_contract_private.parties SET answers=payload,accepted_at=at_time,token_hash=NULL,code_hash=NULL WHERE id=p.id;
  INSERT INTO sales_contract_private.events(envelope,event,party) VALUES(e.id,CASE WHEN p.role='approver' THEN 'approved' ELSE 'signed' END,p.position);
  IF NOT EXISTS(SELECT FROM sales_contract_private.parties WHERE envelope=e.id AND role IN ('signer','approver') AND accepted_at IS NULL) THEN
    UPDATE sales_contract_private.envelopes SET state='signed',completed_at=at_time,
      activation=CASE WHEN plan->>'mode'='none' THEN 'none' ELSE 'pending' END WHERE id=e.id RETURNING * INTO e;
    INSERT INTO sales_contract_private.events(envelope,event) VALUES(e.id,'completed');
  ELSE
    IF p.role='signer' THEN UPDATE sales_contract_private.envelopes SET state='waiting' WHERE id=e.id RETURNING * INTO e; END IF;
    PERFORM sales_contract_private.release_next(e);
  END IF;
  RETURN jsonb_build_object('id',e.id,'state',e.state);
END $$;

-- Notification delivery is deliberately separate from signature commits. No
-- provider call runs with a database lock or retries an ambiguous outcome.
CREATE FUNCTION public.contract_dispatch(p_key text,p_op text,p_id uuid DEFAULT NULL,p_data jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d sales_contract_private.delivery; e sales_contract_private.envelopes; p sales_contract_private.parties; blob bytea;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF p_op='sweep' THEN
    WITH expired AS (UPDATE sales_contract_private.envelopes SET state='expired' WHERE state IN ('sent','waiting') AND expires<=now() RETURNING id)
      INSERT INTO sales_contract_private.events(envelope,event) SELECT id,'expired' FROM expired;
    INSERT INTO sales_contract_private.delivery(party,purpose,due)
      SELECT x.id,'renewal',c.renewal::timestamp AT TIME ZONE 'UTC' FROM sales_contract_private.parties x
      JOIN sales_contract_private.envelopes a ON a.id=x.envelope JOIN public.sales_contracts c ON c.id=a.contract_id
      WHERE c.renewal=(now() AT TIME ZONE 'UTC')::date AND a.state='signed' AND a.final_pdf IS NOT NULL AND x.role='signer'
      ON CONFLICT DO NOTHING;
    RETURN 'true';
  ELSIF p_op='finalize' THEN
    SELECT * INTO e FROM sales_contract_private.envelopes WHERE (p_id IS NULL OR id=p_id) AND state='signed' AND final_pdf IS NULL
      AND (archive_attempt IS NULL OR archive_attempt<now()-interval '5 minutes')
      ORDER BY archive_attempt NULLS FIRST,completed_at LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE sales_contract_private.envelopes SET archive_attempt=now() WHERE id=e.id;
    RETURN jsonb_build_object('id',e.id,'digest',e.digest,'document',encode(e.document,'base64'),'completed',e.completed_at,
      'revision',e.revision,'consent',e.consent,'parties',(SELECT jsonb_agg(jsonb_build_object('name',name,'role',role,'fields',fields,
      'answers',answers,'at',accepted_at,'position',position) ORDER BY position) FROM sales_contract_private.parties
      WHERE envelope=e.id AND accepted_at IS NOT NULL));
  ELSIF p_op='archive' THEN
    blob:=decode(p_data->>'file','base64');
    IF blob IS NULL OR substring(blob FROM 1 FOR 5)<>convert_to('%PDF-','UTF8') THEN RAISE invalid_parameter_value; END IF;
    UPDATE sales_contract_private.envelopes SET final_pdf=blob WHERE id=p_id AND digest=p_data->>'digest' AND state='signed' AND final_pdf IS NULL;
    IF FOUND THEN
      INSERT INTO sales_contract_private.events(envelope,event,note) VALUES(p_id,'archived',encode(sha256(blob),'hex'));
      INSERT INTO sales_contract_private.delivery(party,purpose) SELECT id,'completed' FROM sales_contract_private.parties WHERE envelope=p_id;
    END IF;
    RETURN 'true';
  ELSIF p_op='claim' THEN
    IF (p_data->>'token' ~ '^[A-Za-z0-9_-]{32,64}$') IS NOT TRUE THEN RAISE invalid_parameter_value; END IF;
    SELECT a.* INTO e FROM sales_contract_private.delivery j JOIN sales_contract_private.parties x ON j.party=x.id
      JOIN sales_contract_private.envelopes a ON a.id=x.envelope JOIN public.sites s ON s.id=a.site_id AND s.archived_at IS NULL
      WHERE (p_id IS NULL OR a.id=p_id) AND j.claimed IS NULL AND j.due<=now() AND sales_contract_private.eligible(a,x)
        AND ((a.state='signed')=(j.purpose IN ('completed','payment','renewal')))
      ORDER BY j.due LIMIT 1 FOR UPDATE OF a SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT j.* INTO STRICT d FROM sales_contract_private.delivery j JOIN sales_contract_private.parties x ON x.id=j.party
      WHERE x.envelope=e.id AND j.claimed IS NULL AND j.due<=now() AND sales_contract_private.eligible(e,x)
        AND ((e.state='signed')=(j.purpose IN ('completed','payment','renewal'))) ORDER BY j.due LIMIT 1 FOR UPDATE OF j;
    UPDATE sales_contract_private.delivery SET claimed=clock_timestamp() WHERE id=d.id;
    UPDATE sales_contract_private.parties SET token_hash=sales_contract_private.hash(p_data->>'token'),
      valid_until=CASE WHEN e.state='signed' THEN now()+interval '30 days' ELSE e.expires END,
      attempts=0,sent_codes=0,code_hash=NULL,last_code=NULL,
      session_hash=CASE WHEN e.state='signed' THEN session_hash END WHERE id=d.party RETURNING * INTO p;
    RETURN jsonb_build_object('id',d.id,'to',p.email,'purpose',d.purpose);
  ELSIF p_op='receipt' THEN
    UPDATE sales_contract_private.delivery SET delivered=CASE WHEN p_data->'ok'='true' THEN now() END,
      issue=p_data->'ok' IS DISTINCT FROM 'true'::jsonb WHERE id=p_id AND claimed IS NOT NULL AND delivered IS NULL AND NOT issue RETURNING * INTO STRICT d;
    INSERT INTO sales_contract_private.events(envelope,event,party) SELECT envelope,d.purpose||CASE WHEN d.issue THEN '_unconfirmed' ELSE '_accepted' END,position
      FROM sales_contract_private.parties WHERE id=d.party;
    RETURN 'true';
  END IF;
  RAISE invalid_parameter_value;
END $$;
REVOKE ALL ON FUNCTION public.contract_recipient(text,text,text,jsonb),public.contract_dispatch(text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.contract_recipient(text,text,text,jsonb),public.contract_dispatch(text,text,uuid,jsonb) TO anon,authenticated;
COMMIT;