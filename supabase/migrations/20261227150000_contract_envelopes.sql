BEGIN;
SET LOCAL lock_timeout='5s';

-- Install the SHA-256 digest of a random 32-byte web-only key out of band.
-- An empty table keeps every signing RPC closed until operators opt in.
CREATE TABLE sales_contract_private.gateway (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), digest bytea NOT NULL CHECK(octet_length(digest)=32)
);
CREATE TABLE sales_contract_private.envelopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, contract_id uuid NOT NULL, revision int NOT NULL,
  sender uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'sent' CHECK(state IN ('sent','waiting','signed','voided','declined','changes','expired')),
  ordered boolean NOT NULL, title text NOT NULL, consent text NOT NULL, original bytea, document bytea NOT NULL,
  digest text NOT NULL, final_pdf bytea, completed_at timestamptz, archive_attempt timestamptz,
  plan jsonb NOT NULL, activation text NOT NULL DEFAULT 'none', applied_at timestamptz,
  FOREIGN KEY(site_id,contract_id,revision) REFERENCES public.sales_contract_versions(site_id,contract_id,revision),
  UNIQUE(contract_id,revision), CHECK(octet_length(document) BETWEEN 100 AND 2400000),
  CHECK(octet_length(original)<=1600000 AND octet_length(final_pdf)<=3200000)
);
CREATE TABLE sales_contract_private.parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), envelope uuid NOT NULL REFERENCES sales_contract_private.envelopes(id),
  position int NOT NULL, name text NOT NULL, email text NOT NULL, role text NOT NULL CHECK(role IN ('signer','approver','viewer','copy')),
  fields jsonb NOT NULL, token_hash bytea UNIQUE, valid_until timestamptz, code_hash bytea, code_until timestamptz,
  attempts int NOT NULL DEFAULT 0, sent_codes int NOT NULL DEFAULT 0, last_code timestamptz,
  session_hash bytea UNIQUE, session_until timestamptz, verified_at timestamptz, accepted_at timestamptz,
  answers jsonb, UNIQUE(envelope,position), UNIQUE(envelope,email)
);
CREATE TABLE sales_contract_private.events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, envelope uuid NOT NULL REFERENCES sales_contract_private.envelopes(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), event text NOT NULL, party int, note text
);
CREATE INDEX contract_event_history ON sales_contract_private.events(envelope,id);
CREATE TABLE sales_contract_private.delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), party uuid NOT NULL REFERENCES sales_contract_private.parties(id),
  purpose text NOT NULL CHECK(purpose IN ('invite','reminder','completed','payment','renewal')),
  due timestamptz NOT NULL DEFAULT now(), claimed timestamptz, delivered timestamptz, issue boolean NOT NULL DEFAULT false,
  UNIQUE(party,purpose,due)
);
CREATE INDEX contract_delivery_ready ON sales_contract_private.delivery(due) WHERE claimed IS NULL;
CREATE INDEX contract_pending_final ON sales_contract_private.envelopes(completed_at) WHERE state='signed' AND final_pdf IS NULL;
CREATE INDEX contract_expiry ON sales_contract_private.envelopes(expires) WHERE state IN ('sent','waiting');
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['gateway','envelopes','parties','events','delivery'] LOOP
    EXECUTE format('ALTER TABLE sales_contract_private.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON sales_contract_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  END LOOP;
END $$;

CREATE FUNCTION sales_contract_private.hash(v text) RETURNS bytea LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT sha256(convert_to(v,'UTF8'))
$$;
CREATE FUNCTION sales_contract_private.require_key(k text) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF k IS NULL OR length(k) NOT BETWEEN 43 AND 128 OR NOT EXISTS(SELECT FROM sales_contract_private.gateway
      WHERE digest=sales_contract_private.hash(k)) THEN RAISE insufficient_privilege; END IF;
END $$;

-- Serialized on the envelope. Approvals always precede external recipients.
CREATE FUNCTION sales_contract_private.eligible(e sales_contract_private.envelopes,p sales_contract_private.parties)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT p.envelope=e.id AND (CASE WHEN e.state='signed' THEN e.final_pdf IS NOT NULL
    WHEN e.state NOT IN ('sent','waiting') OR e.expires<=clock_timestamp() OR p.role='copy' OR p.accepted_at IS NOT NULL THEN false
    ELSE NOT EXISTS(SELECT FROM sales_contract_private.parties x WHERE x.envelope=e.id AND x.accepted_at IS NULL AND
      ((x.role='approver' AND p.role<>'approver') OR (e.ordered AND x.role=p.role AND x.position<p.position AND x.role IN ('signer','approver')))) END)
$$;

CREATE FUNCTION sales_contract_private.release_next(e sales_contract_private.envelopes) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  INSERT INTO sales_contract_private.delivery(party,purpose)
    SELECT p.id,'invite' FROM sales_contract_private.parties p WHERE p.envelope=e.id AND sales_contract_private.eligible(e,p)
      AND NOT EXISTS(SELECT FROM sales_contract_private.delivery WHERE party=p.id AND purpose='invite');
  INSERT INTO sales_contract_private.delivery(party,purpose,due)
    SELECT p.id,'reminder',now()+interval '2 days' FROM sales_contract_private.parties p
      WHERE p.envelope=e.id AND p.role IN ('signer','approver') AND sales_contract_private.eligible(e,p)
      AND e.expires>now()+interval '2 days' AND NOT EXISTS(SELECT FROM sales_contract_private.delivery WHERE party=p.id AND purpose='reminder');
END $$;

CREATE FUNCTION sales_contract_private.lock_sent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF EXISTS(SELECT FROM sales_contract_private.envelopes WHERE contract_id=OLD.id AND revision=OLD.revision
      AND state IN ('sent','waiting','signed')) THEN RAISE EXCEPTION 'Frozen revision' USING ERRCODE='40001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_frozen BEFORE UPDATE ON public.sales_contracts FOR EACH ROW EXECUTE FUNCTION sales_contract_private.lock_sent();

CREATE FUNCTION public.contract_freeze(p_key text,p_site uuid,p_id uuid,p_revision int,p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.sales_contracts; e sales_contract_private.envelopes; r jsonb; n int:=0; doc bytea; payer int;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF public.sales_contract_access(p_site) IS NOT TRUE OR public.user_can(p_site,'update') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE site_id=p_site AND id=p_id AND revision=p_revision AND status='review' FOR UPDATE;
  IF NOT sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id)
    OR c.body LIKE '%{{%' OR cardinality(c.recipients)=0 OR jsonb_array_length(p_data->'parties') IS DISTINCT FROM cardinality(c.recipients)
    OR (p_data->>'days')::int NOT BETWEEN 1 AND 90 OR NOT EXISTS(SELECT FROM jsonb_array_elements(p_data->'parties') x WHERE x->>'role'='signer')
    THEN RAISE invalid_parameter_value; END IF;
  doc:=decode(p_data->>'document','base64');
  IF substring(doc FROM 1 FOR 5)<>convert_to('%PDF-','UTF8') OR encode(sha256(doc),'hex') IS DISTINCT FROM p_data->>'digest' THEN RAISE invalid_parameter_value; END IF;
  IF p_data#>>'{plan,mode}' NOT IN ('none','quote','subscription') OR
    (p_data#>>'{plan,mode}'<>'none' AND (public.current_user_site_role(p_site) IS DISTINCT FROM 'owner'
      OR (p_data#>>'{plan,mode}'='quote' AND c.quotation_id IS NULL) OR (p_data#>>'{plan,mode}'='subscription' AND c.subscription_id IS NULL)))
    THEN RAISE insufficient_privilege; END IF;
  payer:=(p_data#>>'{plan,payer}')::int;
  IF payer IS NOT NULL AND (payer NOT BETWEEN 1 AND cardinality(c.recipients) OR p_data#>>'{plan,mode}'='none') THEN RAISE invalid_parameter_value; END IF;
  IF c.quotation_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.quotations q WHERE q.id=c.quotation_id AND q.site_id=p_site
    AND q.status='accepted' AND (q.valid_until IS NULL OR q.valid_until>now()) AND q.total=(c.terms->>'amount')::numeric
    AND q.currency=c.terms->>'currency' AND q.lead_id=c.lead_id AND coalesce(q.tax_total,0)=coalesce((c.terms->>'tax')::numeric,0)
    AND coalesce(q.discount_total,0)=coalesce((c.terms->>'discount')::numeric,0) AND c.terms->'lines'=(
      SELECT jsonb_agg(jsonb_build_object('id',i.id,'item',i.catalog_item_id,'name',i.name,'quantity',i.quantity,'price',i.unit_price,
        'recurring',k.is_recurring) ORDER BY i.id) FROM public.quotation_items i LEFT JOIN public.catalog_items k
        ON k.id=i.catalog_item_id AND k.site_id=p_site WHERE i.quotation_id=q.id)) THEN RAISE serialization_failure; END IF;
  IF c.subscription_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.subscriptions b JOIN public.catalog_items k
    ON k.id=b.catalog_item_id AND k.site_id=p_site WHERE b.id=c.subscription_id AND b.site_id=p_site AND b.status='active'
    AND b.amount=(c.terms->>'amount')::numeric AND coalesce(b.currency,k.currency)=c.terms->>'currency' AND k.id=(c.terms->>'item')::uuid)
    THEN RAISE serialization_failure; END IF;
  INSERT INTO sales_contract_private.envelopes(site_id,contract_id,revision,sender,expires,ordered,title,consent,original,document,digest,plan)
    VALUES(p_site,p_id,p_revision,auth.uid(),now()+make_interval(days=>(p_data->>'days')::int),(p_data->>'ordered')::boolean,
      c.title,p_data->>'consent',decode(p_data->>'original','base64'),doc,p_data->>'digest',p_data->'plan') RETURNING * INTO e;
  FOR r IN SELECT * FROM jsonb_array_elements(p_data->'parties') LOOP
    n:=n+1;
    IF c.recipients[n] IS DISTINCT FROM r->>'name' OR length(r->>'email') NOT BETWEEN 5 AND 254 OR
      (payer=n AND r->>'role'<>'signer') THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO sales_contract_private.parties(envelope,position,name,email,role,fields)
      VALUES(e.id,n,r->>'name',lower(r->>'email'),r->>'role',r->'fields');
  END LOOP;
  INSERT INTO sales_contract_private.events(envelope,event) VALUES(e.id,'sent');
  PERFORM sales_contract_private.release_next(e);
  RETURN e.id;
END $$;

CREATE FUNCTION public.contract_management(p_key text,p_site uuid,p_id uuid,p_revision int,p_op text,p_position int DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.sales_contracts; e sales_contract_private.envelopes; p sales_contract_private.parties;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF public.sales_contract_access(p_site) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE site_id=p_site AND id=p_id;
  IF NOT sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id) THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO e FROM sales_contract_private.envelopes WHERE contract_id=p_id AND revision=p_revision FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF e.state IN ('sent','waiting') AND e.expires<=now() THEN
    UPDATE sales_contract_private.envelopes SET state='expired' WHERE id=e.id RETURNING * INTO e;
    INSERT INTO sales_contract_private.events(envelope,event) VALUES(e.id,'expired');
  END IF;
  IF p_op='void' AND e.state IN ('sent','waiting') AND public.user_can(p_site,'update') THEN
    UPDATE sales_contract_private.envelopes SET state='voided' WHERE id=e.id RETURNING * INTO e;
    INSERT INTO sales_contract_private.events(envelope,event) VALUES(e.id,'voided');
  ELSIF p_op='remind' AND public.user_can(p_site,'update') THEN
    SELECT * INTO STRICT p FROM sales_contract_private.parties WHERE envelope=e.id AND position=p_position;
    IF NOT sales_contract_private.eligible(e,p) OR EXISTS(SELECT FROM sales_contract_private.delivery WHERE party=p.id
      AND claimed>now()-interval '1 minute') THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO sales_contract_private.delivery(party,purpose) VALUES(p.id,CASE WHEN e.state='signed' THEN 'completed' ELSE 'reminder' END);
  ELSIF p_op IN ('original','document','final') THEN
    RETURN to_jsonb(encode(CASE p_op WHEN 'original' THEN e.original WHEN 'document' THEN e.document ELSE e.final_pdf END,'base64'));
  ELSIF p_op<>'status' THEN RAISE invalid_parameter_value; END IF;
  RETURN jsonb_build_object('id',e.id,'state',e.state,'revision',e.revision,'digest',e.digest,'expires',e.expires,'original',e.original IS NOT NULL,
    'final',e.final_pdf IS NOT NULL,'plan',e.plan,'activation',e.activation,'completed',e.completed_at,
    'parties',(SELECT jsonb_agg(jsonb_build_object('name',x.name,'email',x.email,'role',x.role,'position',x.position,'accepted',x.accepted_at,
      'eligible',sales_contract_private.eligible(e,x),'delivery',(SELECT CASE WHEN d.delivered IS NOT NULL THEN 'Accepted by mail provider'
      WHEN d.issue OR d.claimed IS NOT NULL THEN 'Delivery unconfirmed' ELSE 'Queued' END FROM sales_contract_private.delivery d
      WHERE d.party=x.id AND d.due<=now() ORDER BY d.due DESC LIMIT 1)) ORDER BY x.position) FROM sales_contract_private.parties x WHERE x.envelope=e.id),
    'events',(SELECT jsonb_agg(jsonb_build_object('at',created_at,'event',event,'party',party,'note',note) ORDER BY id DESC)
      FROM sales_contract_private.events WHERE envelope=e.id));
END $$;
REVOKE ALL ON FUNCTION sales_contract_private.hash(text),sales_contract_private.require_key(text),
  sales_contract_private.eligible(sales_contract_private.envelopes,sales_contract_private.parties),
  sales_contract_private.release_next(sales_contract_private.envelopes),sales_contract_private.lock_sent() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.contract_freeze(text,uuid,uuid,int,jsonb),public.contract_management(text,uuid,uuid,int,text,int) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_freeze(text,uuid,uuid,int,jsonb),public.contract_management(text,uuid,uuid,int,text,int) TO authenticated;
COMMIT;