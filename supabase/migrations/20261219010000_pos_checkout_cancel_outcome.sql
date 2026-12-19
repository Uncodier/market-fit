BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only the server can attest the fingerprint and the atomic preparation path.
-- Admission, checkout commit and received-cash recovery all lock this same row.
CREATE FUNCTION public.pos_checkout_cancel_outcome(
  p_site_id uuid, p_mutation_id text, p_actor_id uuid, p_reason text,
  p_order_id uuid, p_fingerprint text, p_location_id uuid, p_register_id uuid,
  p_payments jsonb, p_atomic_payment boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a public.pos_checkout_attempts%ROWTYPE; o public.sale_orders%ROWTYPE; s public.sales%ROWTYPE;
  admitted boolean; register_owner uuid; payment_count int; receipt_count int; exact_count int;
  receipt_sale uuid; receipt_order uuid; order_count int; linked_order uuid;
  previous_claims text; previous_role text; previous_sub text;
  review constant jsonb := '{"state":"review_required"}';
  conflict constant jsonb := '{"state":"identity_conflict"}';
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Server checkout cancellation required' USING ERRCODE='42501';
  END IF;
  IF p_site_id IS NULL OR p_actor_id IS NULL OR p_mutation_id IS NULL
    OR length(p_mutation_id) NOT BETWEEN 1 AND 128 OR p_reason IS NULL
    OR length(p_reason) NOT BETWEEN 1 AND 500 OR p_reason !~ '[^[:space:]]'
    OR (p_fingerprint IS NOT NULL AND p_fingerprint !~ '^[0-9a-f]{64}$')
    OR jsonb_typeof(p_payments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid cancellation request' USING ERRCODE='22023';
  END IF;
  payment_count := jsonb_array_length(p_payments);
  IF payment_count > 50 OR (payment_count > 0) <> (p_register_id IS NOT NULL)
    OR (payment_count > 0 AND p_fingerprint IS NOT NULL AND p_location_id IS NULL)
    OR (SELECT count(DISTINCT (p->>'paymentId')::uuid) FROM jsonb_array_elements(p_payments) p) <> payment_count
    OR (p_atomic_payment AND (p_fingerprint IS NULL OR payment_count=0 OR p_order_id IS NULL)) THEN
    RAISE EXCEPTION 'Invalid cancellation evidence' USING ERRCODE='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':' || p_mutation_id,0));
  SELECT * INTO a FROM public.pos_checkout_attempts
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id FOR UPDATE;
  admitted := FOUND;
  IF admitted AND a.actor_id IS DISTINCT FROM p_actor_id THEN RETURN conflict; END IF;

  -- Reauthorize even for a missing admission and idempotent retries. Only a
  -- new fence needs authority over the original shift; its status may be closed.
  IF NOT admitted AND p_fingerprint IS NOT NULL THEN
    IF p_location_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.locations WHERE id=p_location_id AND site_id=p_site_id) THEN RETURN conflict; END IF;
    IF p_register_id IS NOT NULL THEN
      SELECT opened_by INTO register_owner FROM public.pos_register_sessions
        WHERE id=p_register_id AND site_id=p_site_id AND location_id=p_location_id;
      IF NOT FOUND THEN RETURN conflict; END IF;
    END IF;
  END IF;
  previous_claims := current_setting('request.jwt.claims',true);
  previous_role := current_setting('request.jwt.claim.role',true);
  previous_sub := current_setting('request.jwt.claim.sub',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor_id,'role','authenticated')::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',p_actor_id::text,true);
  PERFORM public.pos_register_authorize(p_site_id,coalesce(register_owner,p_actor_id));
  IF public.current_user_has_site_location_restrictions(p_site_id) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Unrestricted checkout access required' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claims',coalesce(previous_claims,''),true);
  PERFORM set_config('request.jwt.claim.role',coalesce(previous_role,''),true);
  PERFORM set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);

  IF admitted AND ((p_fingerprint IS NOT NULL AND (a.fingerprint IS DISTINCT FROM p_fingerprint
      OR a.requested_order_id IS DISTINCT FROM p_order_id))
    OR (p_order_id IS NOT NULL AND a.order_id IS DISTINCT FROM p_order_id)
    OR (a.requested_order_id IS NOT NULL AND a.order_id IS DISTINCT FROM a.requested_order_id)) THEN
    RETURN review;
  END IF;
  linked_order := coalesce(a.order_id,p_order_id);
  IF linked_order IS NOT NULL THEN
    SELECT * INTO o FROM public.sale_orders WHERE site_id=p_site_id AND id=linked_order FOR UPDATE;
    IF NOT FOUND THEN RETURN conflict; END IF;
    SELECT * INTO s FROM public.sales WHERE site_id=p_site_id AND id=o.sale_id FOR UPDATE;
    IF NOT FOUND OR (a.sale_id IS NOT NULL AND a.sale_id IS DISTINCT FROM s.id) THEN RETURN review; END IF;
  END IF;

  -- Only terminal server-owned evidence can restore finalization. Never expose
  -- the rest of the stored result (including customer notes or public tokens).
  IF a.state='completed' THEN
    IF a.sale_id IS NULL OR a.order_id IS NULL OR a.result->'success' IS DISTINCT FROM 'true'::jsonb
      OR a.result ? 'error' OR a.result->>'orderId' IS DISTINCT FROM a.order_id::text
      OR a.result->>'saleId' IS DISTINCT FROM a.sale_id::text THEN RETURN review; END IF;
    RETURN jsonb_build_object('state','completed','orderId',a.order_id,'saleId',a.sale_id,
      'result',(SELECT jsonb_object_agg(key,value) FROM jsonb_each(a.result)
        WHERE key IN ('success','orderId','saleId','orderNumber','kitchenDelta','fulfillment','inventoryReviewRequired')));
  END IF;

  -- Retained register entries are immutable. A subset, reused ID or a wrong
  -- shift/amount is evidence against cancellation, not evidence of completion.
  IF payment_count > 0 THEN
    SELECT count(*),count(*) FILTER (WHERE r.site_id=p_site_id AND r.actor_id=p_actor_id
      AND r.session_id=p_register_id AND r.method=p->>'method' AND r.amount=(p->>'amount')::numeric
      AND r.tendered=coalesce(p->>'tendered',p->>'amount')::numeric AND r.change=coalesce(p->>'change','0')::numeric),
      CASE WHEN count(DISTINCT r.sale_id)=1 THEN min(r.sale_id::text)::uuid END
    INTO receipt_count,exact_count,receipt_sale FROM jsonb_array_elements(p_payments) p
      JOIN public.pos_register_receipts r ON r.id=(p->>'paymentId')::uuid;
    IF receipt_count > 0 THEN
      IF exact_count<>payment_count OR receipt_sale IS NULL OR (a.sale_id IS NOT NULL AND a.sale_id<>receipt_sale)
        OR a.state IN ('processing','rejected') THEN RETURN review; END IF;
      SELECT count(*),min(so.id::text)::uuid INTO order_count,receipt_order
        FROM public.sale_orders so JOIN public.sales sale ON sale.id=so.sale_id AND sale.site_id=so.site_id
        WHERE so.site_id=p_site_id AND so.sale_id=receipt_sale;
      IF order_count<>1 OR (linked_order IS NOT NULL AND receipt_order<>linked_order) THEN RETURN review; END IF;
      RETURN jsonb_build_object('state','payment_recorded','orderId',receipt_order,'saleId',receipt_sale);
    END IF;
  END IF;
  IF a.sale_id IS NOT NULL OR (a.result IS NOT NULL AND (a.state<>'rejected' OR a.result->>'success'='true'))
    OR EXISTS (SELECT 1 FROM public.pos_client_mutations WHERE site_id=p_site_id AND client_mutation_id::text=p_mutation_id)
    THEN RETURN review; END IF;

  IF NOT admitted THEN
    IF p_fingerprint IS NULL THEN RETURN jsonb_build_object('state','not_found'); END IF;
  ELSIF a.state IN ('review_required','writes_started') AND p_atomic_payment IS NOT TRUE THEN
    IF a.state='writes_started' THEN RETURN jsonb_build_object('state','processing'); END IF;
    RETURN review;
  END IF;
  -- For writes_started/review_required, the matched payload is restricted to
  -- atomic existing-order payments with no earlier side effects. Commit would
  -- have set a.sale_id under this lock. Rotation fences a still-delayed commit.
  -- A duplicate that was never admitted has no writer to take over. Another
  -- cashier may already have settled this order. Fence only the unused key;
  -- leave unrelated receipts, the order balance and every other claim intact.
  IF NOT admitted AND linked_order IS NOT NULL AND payment_count > 0 THEN
    IF jsonb_typeof(s.payments) IS DISTINCT FROM 'array' OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(s.payments) saved
        JOIN jsonb_array_elements(p_payments) queued
          ON lower(saved->>'payment_id')=lower(queued->>'paymentId')
    ) THEN RETURN review; END IF;
  END IF;
  IF linked_order IS NOT NULL AND a.state IN ('review_required','writes_started') AND (
    s.status IS DISTINCT FROM 'pending' OR s.payments IS DISTINCT FROM '[]'::jsonb
    OR (s.amount_due=s.amount AND s.amount=o.total AND o.total>0 AND o.status IN ('pending','in_progress','completed')) IS NOT TRUE
    OR EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE sale_id=s.id)) THEN RETURN review; END IF;

  IF NOT admitted THEN
    -- Insert terminal evidence directly: a DIFFERENT unresolved attempt on
    -- this order is not ours to modify, and must retain its unique order lock.
    INSERT INTO public.pos_checkout_attempts(site_id,client_mutation_id,actor_id,requested_order_id,order_id,
      fingerprint,owner_token,state,cancelled_at,cancelled_by,cancelled_reason)
    VALUES(p_site_id,p_mutation_id,p_actor_id,p_order_id,p_order_id,p_fingerprint,gen_random_uuid(),
      'rejected',clock_timestamp(),p_actor_id,p_reason);
  ELSIF a.cancelled_at IS NULL THEN
    UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),
      cancelled_at=clock_timestamp(),cancelled_by=p_actor_id,cancelled_reason=p_reason,updated_at=clock_timestamp()
      WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
  END IF;
  RETURN jsonb_build_object('state','rejected','orderId',linked_order,'saleId',NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.pos_checkout_cancel_outcome(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_checkout_cancel_outcome(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean)
  TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;