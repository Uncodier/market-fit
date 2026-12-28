BEGIN;
SET LOCAL lock_timeout='5s';

-- A receipt maps a signed obligation to the actual Sales or Subscriptions
-- record. There is never an independently writable contract balance.
CREATE TABLE sales_contract_private.effects (
  envelope uuid REFERENCES sales_contract_private.envelopes(id), effect text NOT NULL,
  sale_id uuid UNIQUE REFERENCES public.sales(id), subscription_id uuid REFERENCES public.subscriptions(id),
  quotation_id uuid UNIQUE REFERENCES public.quotations(id), first_period date, last_period date,
  PRIMARY KEY(envelope,effect),CHECK(sale_id IS NOT NULL OR subscription_id IS NOT NULL)
);
CREATE INDEX contract_effect_subscription ON sales_contract_private.effects(subscription_id) WHERE subscription_id IS NOT NULL;
ALTER TABLE sales_contract_private.effects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sales_contract_private.effects FROM PUBLIC,anon,authenticated,service_role;

-- Use the worker's UTC, next-month-clamped calendar, including February.
CREATE FUNCTION sales_contract_private.advance(d date,n int) RETURNS date LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
BEGIN
  IF n NOT BETWEEN 0 AND 120 THEN RAISE invalid_parameter_value; END IF;
  FOR i IN 1..n LOOP d:=(d+interval '1 month')::date; END LOOP;
  RETURN d;
END $$;

CREATE FUNCTION sales_contract_private.invoices(e sales_contract_private.envelopes,links boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'amount',s.amount,'due',s.amount_due,'currency',s.currency,
    'status',s.status,'subscription',s.subscription_id,'link',CASE WHEN links AND s.amount_due>0 AND s.status IN ('pending','completed')
      AND s.public_access_token_revoked_at IS NULL AND s.public_access_token_expires_at>now() THEN s.public_access_token END)
    ORDER BY s.sale_date,s.id),'[]')
  FROM public.sales s JOIN public.sales_contracts c ON c.id=e.contract_id AND c.site_id=s.site_id AND c.lead_id=s.lead_id
  WHERE s.site_id=e.site_id AND EXISTS(SELECT FROM sales_contract_private.effects f WHERE f.envelope=e.id AND
    (f.sale_id=s.id OR (f.subscription_id=s.subscription_id AND NOT links AND
      s.product_details->>'billing_period_start' BETWEEN f.first_period::text AND f.last_period::text)))
$$;

CREATE FUNCTION public.contract_payment_links(p_key text,p_session text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e sales_contract_private.envelopes;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  SELECT a.* INTO STRICT e FROM sales_contract_private.envelopes a JOIN sales_contract_private.parties p ON p.envelope=a.id
    JOIN public.sites s ON s.id=a.site_id AND s.archived_at IS NULL WHERE p.session_hash=sales_contract_private.hash(p_session)
      AND p.session_until>now() AND p.accepted_at IS NOT NULL AND p.role='signer' AND p.position=(a.plan->>'payer')::int
      AND a.state='signed' AND a.final_pdf IS NOT NULL AND a.applied_at IS NOT NULL
      AND EXISTS(SELECT FROM public.sales_contract_settings WHERE site_id=a.site_id AND collection);
  RETURN sales_contract_private.invoices(e,true);
END $$;

CREATE FUNCTION public.contract_billing(p_key text,p_site uuid,p_id uuid,p_revision int,p_op text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE e sales_contract_private.envelopes; c public.sales_contracts; q public.quotations; b public.subscriptions;
  existing public.sales; line jsonb; gross numeric; upfront numeric; recurring numeric:=0; charge numeric;
  months int; net int; percent int; anchor date; end_day date; next_day date; sale uuid; sub uuid; payer int; issued boolean:=false;
  part text; marker uuid;
BEGIN
  PERFORM sales_contract_private.require_key(p_key);
  IF public.sales_contract_access(p_site) IS NOT TRUE OR p_op IS NULL OR p_op NOT IN ('activate','milestone','invoices') THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM public.sales_contracts WHERE id=p_id AND site_id=p_site AND revision=p_revision FOR SHARE;
  IF sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT e FROM sales_contract_private.envelopes WHERE contract_id=p_id AND revision=p_revision AND state='signed' FOR UPDATE;
  IF p_op='invoices' THEN RETURN jsonb_build_object('invoices',sales_contract_private.invoices(e,false)); END IF;
  IF public.current_user_site_role(p_site) IS DISTINCT FROM 'owner' OR public.user_can(p_site,'insert') IS NOT TRUE OR
    e.final_pdf IS NULL OR e.plan->>'mode' NOT IN ('quote','subscription') THEN RAISE insufficient_privilege; END IF;
  IF (p_op='activate' AND e.applied_at IS NOT NULL) OR (p_op='milestone' AND e.activation='applied') THEN
    RETURN jsonb_build_object('invoices',sales_contract_private.invoices(e,false)); END IF;
  IF (p_op='milestone') IS DISTINCT FROM (e.activation='deposit') THEN RAISE invalid_parameter_value; END IF;
  months:=(e.plan->>'months')::int; percent:=(e.plan->>'deposit')::int; net:=(e.plan->>'net')::int; payer:=(e.plan->>'payer')::int;
  gross:=(c.terms->>'amount')::numeric; anchor:=current_date;
  IF months NOT BETWEEN 1 AND 120 OR percent NOT BETWEEN 1 AND 100 OR net NOT BETWEEN 0 AND 180 OR
    gross IS NULL OR gross NOT BETWEEN 0.01 AND 999999999999 OR gross<>round(gross,2) THEN RAISE invalid_parameter_value; END IF;
  IF e.plan->>'mode'='subscription' THEN
    -- A linked plan keeps its original identity, price and historical invoices.
    SELECT * INTO STRICT b FROM public.subscriptions WHERE site_id=p_site AND id=c.subscription_id AND lead_id=c.lead_id AND status='active' FOR UPDATE;
    IF b.amount<>gross OR b.catalog_item_id IS DISTINCT FROM (c.terms->>'item')::uuid OR b.next_billing_date IS NULL OR
      (b.currency IS NOT NULL AND b.currency<>c.terms->>'currency') OR b.next_billing_date::date<current_date OR percent<>100
      OR EXISTS(SELECT FROM public.sales WHERE subscription_id=b.id AND site_id=p_site AND product_details->>'billing_period_start'>=b.next_billing_date::date::text)
      THEN RAISE invalid_parameter_value; END IF;
    anchor:=b.next_billing_date::date; end_day:=sales_contract_private.advance(anchor,months)-1;
    IF b.end_date::date>end_day OR payer IS NOT NULL OR EXISTS(SELECT FROM sales_contract_private.effects
        WHERE subscription_id=b.id AND first_period<=end_day AND last_period>=anchor) THEN RAISE invalid_parameter_value; END IF;
    UPDATE public.subscriptions SET end_date=end_day,due_date=anchor+net,updated_at=now() WHERE id=b.id;
    INSERT INTO sales_contract_private.effects VALUES(e.id,'renew',NULL,b.id,NULL,anchor,end_day);
  ELSE
    SELECT * INTO STRICT q FROM public.quotations WHERE site_id=p_site AND id=c.quotation_id AND lead_id=c.lead_id AND purpose='sales' AND status='accepted' FOR UPDATE;
    IF q.checkout_claim_id IS NOT NULL OR q.total IS DISTINCT FROM gross OR q.currency<>c.terms->>'currency' OR
       coalesce(q.tax_total,0)<>coalesce((c.terms->>'tax')::numeric,0) OR coalesce(q.discount_total,0)<>coalesce((c.terms->>'discount')::numeric,0) OR
       EXISTS(SELECT FROM sales_contract_private.effects WHERE quotation_id=q.id AND envelope<>e.id) THEN RAISE invalid_parameter_value; END IF;
    SELECT * INTO existing FROM public.sales WHERE quotation_id=q.id FOR UPDATE;
    IF p_op='activate' AND (FOUND OR q.checkout_sale_id IS NOT NULL OR q.checkout_order_id IS NOT NULL) THEN
      IF existing.id IS NULL OR existing.site_id<>p_site OR existing.lead_id IS DISTINCT FROM c.lead_id OR existing.amount<>gross
        OR existing.currency IS DISTINCT FROM q.currency OR existing.status NOT IN ('pending','completed') OR percent<>100
        OR (q.checkout_sale_id IS NOT NULL AND existing.id<>q.checkout_sale_id) THEN RAISE invalid_parameter_value; END IF;
      INSERT INTO sales_contract_private.effects VALUES(e.id,'converted',existing.id,NULL,q.id,NULL,NULL);
      IF payer IS NOT NULL AND existing.amount_due>0 THEN
        IF existing.public_access_token_revoked_at IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
        UPDATE public.sales SET public_access_token=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),
          public_access_token_expires_at=now()+interval '30 days' WHERE id=existing.id
          AND (public_access_token IS NULL OR public_access_token_expires_at<=now() OR public_access_token_expires_at IS NULL);
        issued:=true;
      END IF;
    ELSE
      IF p_op='milestone' AND NOT EXISTS(SELECT FROM sales_contract_private.effects f JOIN public.sales s ON f.sale_id=s.id
        WHERE f.envelope=e.id AND f.effect='deposit' AND s.site_id=p_site AND s.lead_id=c.lead_id AND s.currency=q.currency
          AND s.amount=round(gross*percent/100,2) AND s.amount_due=0 AND s.status='completed') THEN RAISE invalid_parameter_value; END IF;
      FOR line IN SELECT * FROM jsonb_array_elements(c.terms->'lines') LOOP
        IF NOT EXISTS(SELECT FROM public.quotation_items i LEFT JOIN public.catalog_items k ON k.id=i.catalog_item_id AND k.site_id=p_site
          WHERE i.quotation_id=q.id AND i.id=(line->>'id')::uuid AND i.quantity=(line->>'quantity')::int AND i.unit_price=(line->>'price')::numeric
          AND i.catalog_item_id IS NOT DISTINCT FROM (line->>'item')::uuid AND i.name IS NOT DISTINCT FROM line->>'name'
          AND (i.catalog_item_id IS NULL OR (k.id IS NOT NULL AND k.is_recurring IS NOT DISTINCT FROM (line->>'recurring')::boolean))) THEN RAISE invalid_parameter_value; END IF;
        IF (line->>'recurring')::boolean THEN recurring:=recurring+(line->>'quantity')::int*(line->>'price')::numeric; END IF;
      END LOOP;
      IF jsonb_array_length(c.terms->'lines')<>(SELECT count(*) FROM public.quotation_items WHERE quotation_id=q.id) OR
        (recurring>0 AND (percent<>100 OR coalesce(q.tax_total,0)<>0 OR coalesce(q.discount_total,0)<>0)) THEN RAISE invalid_parameter_value; END IF;
      upfront:=round(gross*percent/100,2);
      IF percent<100 AND (upfront<=0 OR upfront>=gross) THEN RAISE invalid_parameter_value; END IF;
      marker:=CASE WHEN p_op='activate' THEN q.id END;
      -- Issue at most one non-periodic obligation, and exactly one first cycle per plan.
      FOR line IN SELECT * FROM jsonb_array_elements(jsonb_build_array('{}'::jsonb)||(c.terms->'lines')) LOOP
        sub:=NULL;
        IF line='{}' THEN
          charge:=CASE WHEN p_op='milestone' THEN gross-upfront ELSE upfront-recurring END;
          IF charge=0 THEN CONTINUE; END IF;
          part:=CASE WHEN p_op='milestone' THEN 'balance' WHEN percent<100 THEN 'deposit' ELSE 'one-time' END;
        ELSIF (line->>'recurring')::boolean THEN
          part:=line->>'id'; charge:=(line->>'quantity')::int*(line->>'price')::numeric;
          next_day:=sales_contract_private.advance(anchor,1); end_day:=sales_contract_private.advance(anchor,months)-1;
          INSERT INTO public.subscriptions(site_id,lead_id,catalog_item_id,status,start_date,next_billing_date,end_date,amount,currency,buyer_user_id,location_id,due_date)
            VALUES(p_site,c.lead_id,(line->>'item')::uuid,'active',anchor,next_day,end_day,charge,q.currency,q.buyer_user_id,q.location_id,next_day+net) RETURNING id INTO sub;
        ELSE CONTINUE; END IF;
        IF charge<=0 OR charge<>round(charge,2) THEN RAISE invalid_parameter_value; END IF;
        INSERT INTO public.sales(site_id,user_id,lead_id,quotation_id,subscription_id,title,amount,amount_due,currency,status,sale_date,due_date,
          buyer_user_id,location_id,source,channel,product_details,public_access_token,public_access_token_expires_at)
          VALUES(p_site,auth.uid(),c.lead_id,marker,sub,c.title||' · '||coalesce(line->>'name',part),charge,charge,q.currency,'pending',anchor,anchor+net,
            q.buyer_user_id,q.location_id,'quote','manual',jsonb_build_object('contract_envelope',e.id,'effect',part)||CASE WHEN sub IS NULL THEN '{}'::jsonb ELSE
            jsonb_build_object('subscription_id',sub,'billing_cycle',anchor::text||'T00:00:00.000Z','billing_period_start',anchor,'billing_period_end',next_day) END,
            CASE WHEN payer IS NOT NULL THEN replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') END,
            CASE WHEN payer IS NOT NULL THEN now()+interval '30 days' END) RETURNING id INTO sale;
        INSERT INTO sales_contract_private.effects VALUES(e.id,part,sale,sub,marker,anchor,CASE WHEN sub IS NOT NULL THEN end_day END);
        marker:=NULL; issued:=true;
      END LOOP;
    END IF;
  END IF;
  UPDATE sales_contract_private.envelopes SET activation=CASE WHEN percent<100 AND p_op='activate' THEN 'deposit' ELSE 'applied' END,
    applied_at=coalesce(applied_at,now()) WHERE id=e.id;
  IF payer IS NOT NULL AND issued THEN
    INSERT INTO sales_contract_private.delivery(party,purpose) SELECT id,'payment' FROM sales_contract_private.parties WHERE envelope=e.id AND position=payer;
  END IF;
  INSERT INTO sales_contract_private.events(envelope,event) VALUES(e.id,CASE WHEN p_op='activate' THEN 'activation_applied' ELSE 'balance_issued' END);
  RETURN jsonb_build_object('id',e.id,'invoices',sales_contract_private.invoices(e,false));
END $$;

CREATE FUNCTION sales_contract_private.guard_period() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE b public.subscriptions; first_day date;
BEGIN
  IF NEW.subscription_id IS NULL OR NOT EXISTS(SELECT FROM sales_contract_private.effects WHERE subscription_id=NEW.subscription_id) THEN RETURN NEW; END IF;
  SELECT * INTO STRICT b FROM public.subscriptions WHERE id=NEW.subscription_id AND site_id=NEW.site_id FOR SHARE;
  first_day:=coalesce((NEW.product_details->>'billing_period_start')::date,NEW.sale_date);
  IF b.status<>'active' OR first_day>b.end_date::date OR NEW.lead_id IS DISTINCT FROM b.lead_id OR
    (NEW.channel IS DISTINCT FROM 'manual' AND (first_day<>b.next_billing_date::date OR NEW.amount<>b.amount)) THEN RAISE invalid_parameter_value; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_period_guard BEFORE INSERT ON public.sales FOR EACH ROW EXECUTE FUNCTION sales_contract_private.guard_period();
REVOKE ALL ON FUNCTION sales_contract_private.advance(date,int),sales_contract_private.invoices(sales_contract_private.envelopes,boolean),
  sales_contract_private.guard_period(),public.contract_payment_links(text,text),public.contract_billing(text,uuid,uuid,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.contract_payment_links(text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.contract_billing(text,uuid,uuid,int,text) TO authenticated;
COMMIT;