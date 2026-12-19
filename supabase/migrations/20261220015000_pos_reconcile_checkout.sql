BEGIN;
SET LOCAL lock_timeout = '5s';

-- Reconcile admission and result records only. Never collect, refund, change
-- an order or replay fulfillment. The caller derives the fingerprint and the
-- atomic-payment eligibility from a validated original dispatch.
CREATE FUNCTION public.pos_reconcile_checkout(
  p_site_id uuid, p_mutation_id text, p_actor_id uuid, p_order_id uuid, p_fingerprint text,
  p_location_id uuid, p_register_id uuid, p_payments jsonb, p_atomic_payment boolean,
  p_lines jsonb, p_intent text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a public.pos_checkout_attempts%ROWTYPE; o public.sale_orders%ROWTYPE; s public.sales%ROWTYPE;
  m public.pos_client_mutations%ROWTYPE; decision jsonb; result_data jsonb; receipt_count int;
  review constant jsonb := '{"state":"review_required"}';
  reason constant text := 'Automatic reconciliation: original checkout did not commit';
  claims text; previous_role text; previous_sub text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Server reconciliation required' USING ERRCODE='42501';
  END IF;
  IF p_site_id IS NULL OR p_mutation_id IS NULL OR length(p_mutation_id) NOT BETWEEN 1 AND 128
    OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_payments) IS DISTINCT FROM 'array' THEN RETURN review; END IF;
  receipt_count := jsonb_array_length(p_payments);
  IF receipt_count>50 OR (receipt_count>0)<>(p_register_id IS NOT NULL)
    OR (p_atomic_payment AND (receipt_count=0 OR p_order_id IS NULL))
    OR (SELECT count(DISTINCT (p->>'paymentId')::uuid) FROM jsonb_array_elements(p_payments) p)<>receipt_count
    THEN RETURN review; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':' || p_mutation_id,0));
  IF p_order_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':order:' || p_order_id::text,0));
  END IF;
  SELECT * INTO a FROM public.pos_checkout_attempts WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id FOR UPDATE;
  IF FOUND AND (a.actor_id IS DISTINCT FROM p_actor_id OR a.fingerprint IS DISTINCT FROM p_fingerprint
    OR a.requested_order_id IS DISTINCT FROM p_order_id
    OR (p_order_id IS NOT NULL AND a.order_id IS DISTINCT FROM p_order_id)) THEN RETURN review; END IF;

  claims := current_setting('request.jwt.claims',true);
  previous_role := current_setting('request.jwt.claim.role',true);
  previous_sub := current_setting('request.jwt.claim.sub',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor_id,'role','authenticated')::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',p_actor_id::text,true);
  PERFORM public.pos_register_authorize(p_site_id,p_actor_id);
  IF public.current_user_has_site_location_restrictions(p_site_id) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Unrestricted checkout access required' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claims',coalesce(claims,''),true);
  PERFORM set_config('request.jwt.claim.role',coalesce(previous_role,''),true);
  PERFORM set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);

  IF a.state IN ('processing','writes_started') THEN RETURN '{"state":"processing"}'; END IF;
  IF a.state='rejected' THEN
    RETURN jsonb_build_object('state','rejected','orderId',a.order_id,'saleId',NULL) ||
      CASE WHEN a.cancelled_order THEN '{"orderCancelled":true}'::jsonb ELSE '{}'::jsonb END;
  END IF;
  IF a.state='completed' THEN
    RETURN public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,reason,p_order_id,
      p_fingerprint,p_location_id,p_register_id,p_payments,p_atomic_payment);
  END IF;
  SELECT * INTO m FROM public.pos_client_mutations WHERE site_id=p_site_id AND client_mutation_id::text=p_mutation_id FOR UPDATE;
  IF a.state IS NULL AND (m.site_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.pos_register_receipts r
    JOIN jsonb_array_elements(p_payments) p ON r.id=(p->>'paymentId')::uuid)) THEN RETURN review; END IF;

  IF coalesce(a.order_id,p_order_id) IS NOT NULL THEN
    SELECT * INTO o FROM public.sale_orders WHERE site_id=p_site_id AND id=coalesce(a.order_id,p_order_id) FOR UPDATE;
    IF NOT FOUND OR (p_order_id IS NOT NULL AND o.id<>p_order_id) THEN RETURN review; END IF;
    SELECT * INTO s FROM public.sales WHERE site_id=p_site_id AND id=o.sale_id FOR UPDATE;
    IF NOT FOUND OR EXISTS (SELECT 1 FROM public.sale_orders WHERE sale_id=s.id AND id<>o.id) THEN RETURN review; END IF;
  END IF;

  -- Only checkout's owner-token transition can write this checkpoint. An
  -- editable mutation or a matching payment alone cannot attest finalization.
  IF a.state='review_required' AND a.result IS NOT NULL THEN
    IF a.result->'success' IS DISTINCT FROM 'true'::jsonb OR a.result ? 'error' OR o.id IS NULL
      OR a.result->'quotationCompleted' IS DISTINCT FROM 'false'::jsonb
      OR a.sale_id IS DISTINCT FROM s.id OR a.result->>'orderId' IS DISTINCT FROM o.id::text
      OR a.result->>'saleId' IS DISTINCT FROM s.id::text OR a.cancelled_at IS NOT NULL
      OR (SELECT count(*) FROM jsonb_array_elements(p_payments) p JOIN public.pos_register_receipts r
        ON r.id=(p->>'paymentId')::uuid AND r.site_id=p_site_id AND r.sale_id=s.id AND r.actor_id=p_actor_id
        AND r.session_id=p_register_id AND r.method=p->>'method' AND r.amount=(p->>'amount')::numeric
        AND r.tendered=coalesce(p->>'tendered',p->>'amount')::numeric AND r.change=coalesce(p->>'change','0')::numeric
        AND s.payments @> jsonb_build_array(jsonb_build_object('payment_id',r.id,'register_session_id',r.session_id,
          'recorded_by',r.actor_id,'method',r.method,'amount',r.amount,'tendered',r.tendered,'change',r.change,'status','completed')))<>receipt_count
      THEN RETURN review; END IF;
    result_data := a.result || jsonb_build_object('intent',p_intent);
    IF m.site_id IS NULL THEN
      INSERT INTO public.pos_client_mutations(site_id,client_mutation_id,kind,order_id,sale_id,result)
        VALUES(p_site_id,p_mutation_id,'checkout',o.id,s.id,result_data) ON CONFLICT DO NOTHING;
      IF NOT FOUND THEN RETURN review; END IF;
    ELSIF m.kind IS DISTINCT FROM 'checkout' OR m.order_id IS DISTINCT FROM o.id OR m.sale_id IS DISTINCT FROM s.id
      OR m.result IS DISTINCT FROM result_data THEN RETURN review; END IF;
    UPDATE public.pos_checkout_attempts SET state='completed',result=a.result-'quotationCompleted',updated_at=clock_timestamp()
      WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
    RETURN public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,reason,p_order_id,
      p_fingerprint,p_location_id,p_register_id,p_payments,p_atomic_payment);
  END IF;

  IF a.sale_id IS NOT NULL OR m.site_id IS NOT NULL OR a.result IS NOT NULL OR a.cancelled_at IS NOT NULL THEN RETURN review; END IF;
  IF a.state IS NULL AND (p_order_id IS NULL OR receipt_count=0) THEN RETURN '{"state":"not_found"}'; END IF;
  IF receipt_count>0 AND p_atomic_payment IS NOT TRUE THEN RETURN review; END IF;
  IF o.id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.pos_register_receipts r JOIN jsonb_array_elements(p_payments) p
      ON r.id=(p->>'paymentId')::uuid) OR jsonb_typeof(s.payments) IS DISTINCT FROM 'array'
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.payments) saved JOIN jsonb_array_elements(p_payments) p
        ON lower(saved->>'payment_id')=lower(p->>'paymentId')) THEN RETURN review; END IF;
    IF s.source='pos' AND s.status='completed' AND s.amount_due=0 AND s.amount=o.total AND o.total>0
      AND o.status IN ('pending','in_progress','completed')
      AND receipt_count>0 AND EXISTS (SELECT 1 FROM public.pos_checkout_attempts other
        WHERE other.site_id=p_site_id AND other.order_id=o.id AND other.sale_id=s.id AND other.state='completed'
          AND other.client_mutation_id<>p_mutation_id AND other.result->'success'='true'::jsonb
          AND other.result->>'orderId'=o.id::text AND other.result->>'saleId'=s.id::text)
      AND (SELECT sum(r.amount) FROM public.pos_register_receipts r WHERE r.site_id=p_site_id AND r.sale_id=s.id
        AND s.payments @> jsonb_build_array(jsonb_build_object('payment_id',r.id,'register_session_id',r.session_id,
          'recorded_by',r.actor_id,'method',r.method,'amount',r.amount,'tendered',r.tendered,'change',r.change,'status','completed')))=s.amount
      AND (SELECT count(*) FROM public.pos_register_receipts WHERE sale_id=s.id)=jsonb_array_length(s.payments)
    THEN
      -- The original atomic write would have linked its sale under this lock.
      IF a.state IS NULL THEN
        RETURN public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,'Already settled by another checkout',
          p_order_id,p_fingerprint,p_location_id,p_register_id,p_payments,true);
      END IF;
      UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),cancelled_by=p_actor_id,
        cancelled_at=clock_timestamp(),updated_at=clock_timestamp(),cancelled_reason='Already settled by another checkout'
        WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
      RETURN jsonb_build_object('state','rejected','orderId',o.id,'saleId',NULL);
    END IF;
    IF a.state IS NULL AND o.status IN ('pending','in_progress','completed') AND s.status='pending'
      AND s.amount_due=s.amount AND s.amount=o.total AND o.total>0 AND s.payments='[]'::jsonb
      AND NOT EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE sale_id=s.id)
      THEN RETURN '{"state":"not_found"}'; END IF;
    IF s.source IS DISTINCT FROM 'pos' OR s.payments IS DISTINCT FROM '[]'::jsonb
      OR (s.amount_due=s.amount AND s.amount=o.total AND o.total>0) IS NOT TRUE
      OR EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE sale_id=s.id) THEN RETURN review; END IF;
    IF o.status='cancelled' AND s.status IN ('pending','cancelled') THEN
      IF a.state IS NULL THEN
        decision := public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,reason,p_order_id,
          p_fingerprint,p_location_id,p_register_id,p_payments,p_atomic_payment);
      ELSE
        UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),cancelled_by=p_actor_id,
          cancelled_at=clock_timestamp(),updated_at=clock_timestamp(),cancelled_reason=reason
          WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
        decision := jsonb_build_object('state','rejected','orderId',o.id,'saleId',NULL);
      END IF;
    ELSIF a.state='review_required' AND p_atomic_payment AND s.status='pending' THEN
      RETURN public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,reason,p_order_id,
        p_fingerprint,p_location_id,p_register_id,p_payments,true);
    ELSE RETURN review; END IF;
  ELSE
    -- Unlinked unpaid sends require the existing unique, exact line match.
    IF a.state IS DISTINCT FROM 'review_required' OR receipt_count<>0 THEN RETURN review; END IF;
    decision := public.pos_checkout_cancel_reviewed(p_site_id,p_mutation_id,p_actor_id,reason,p_order_id,
      p_fingerprint,p_location_id,p_register_id,p_payments,false,p_lines);
  END IF;
  IF decision->>'state'='rejected' AND decision->>'orderId' IS NOT NULL THEN
    UPDATE public.pos_checkout_attempts SET cancelled_order=true WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
    RETURN decision || '{"orderCancelled":true}'::jsonb;
  END IF;
  RETURN decision;
END;
$$;
REVOKE ALL ON FUNCTION public.pos_reconcile_checkout(uuid,text,uuid,uuid,text,uuid,uuid,jsonb,boolean,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_reconcile_checkout(uuid,text,uuid,uuid,text,uuid,uuid,jsonb,boolean,jsonb,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;