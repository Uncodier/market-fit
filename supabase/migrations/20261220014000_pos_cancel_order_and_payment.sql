BEGIN;
SET LOCAL lock_timeout = '5s';

-- Preserve the operator's choice across lost responses. A rejected payment alone
-- must never be interpreted as authorization to cancel the order later.
ALTER TABLE public.pos_checkout_attempts ADD COLUMN cancelled_order boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT pos_cancelled_order_terminal CHECK (NOT cancelled_order OR (state='rejected' AND cancelled_at IS NOT NULL));

CREATE FUNCTION public.pos_cancel_order_and_payment(
  p_site_id uuid, p_mutation_id text, p_actor_id uuid, p_reason text,
  p_order_id uuid, p_fingerprint text, p_location_id uuid, p_register_id uuid,
  p_payments jsonb, p_atomic_payment boolean, p_lines jsonb, p_expected_updated_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  prior public.pos_checkout_attempts%ROWTYPE; o public.sale_orders%ROWTYPE; s public.sales%ROWTYPE;
  decision jsonb; line_id uuid; receipt jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Server checkout cancellation required' USING ERRCODE='42501';
  END IF;
  IF p_fingerprint IS NULL THEN RETURN '{"state":"review_required"}'; END IF;
  PERFORM public.lock_site_license(p_site_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':' || p_mutation_id,0));
  IF p_order_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':order:' || p_order_id::text,0));
  END IF;
  SELECT * INTO prior FROM public.pos_checkout_attempts
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id FOR UPDATE;

  -- Reuse actor, admission, receipt and precommit checks. Any subsequent
  -- refusal must roll back this decision too, including a newly inserted fence.
  decision := public.pos_checkout_cancel_reviewed(p_site_id,p_mutation_id,p_actor_id,p_reason,
    p_order_id,p_fingerprint,p_location_id,p_register_id,p_payments,p_atomic_payment,p_lines);
  -- A reviewed unpaid edit has no payment commit to reverse. Only an already
  -- linked, unchanged order may be closed here, never an in-flight send.
  IF decision='{"state":"review_required"}'::jsonb AND p_order_id IS NOT NULL
    AND p_payments='[]'::jsonb AND prior.state='review_required' AND prior.actor_id=p_actor_id
    AND prior.requested_order_id=p_order_id AND prior.order_id=p_order_id AND prior.fingerprint=p_fingerprint
    AND prior.result IS NULL AND prior.sale_id IS NULL AND prior.cancelled_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.pos_client_mutations WHERE site_id=p_site_id AND client_mutation_id::text=p_mutation_id)
  THEN
    UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),cancelled_at=clock_timestamp(),
      cancelled_by=p_actor_id,cancelled_reason=p_reason,updated_at=clock_timestamp()
      WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
    decision := jsonb_build_object('state','rejected','orderId',p_order_id,'saleId',NULL);
  END IF;
  IF decision->>'state' IS DISTINCT FROM 'rejected' THEN RETURN decision; END IF;
  IF prior.cancelled_order THEN RETURN decision || '{"orderCancelled":true}'::jsonb; END IF;
  IF prior.state='rejected' THEN RAISE SQLSTATE 'P2001'; END IF;

  IF decision->>'orderId' IS NOT NULL THEN
    SELECT * INTO STRICT o FROM public.sale_orders
      WHERE site_id=p_site_id AND id=(decision->>'orderId')::uuid FOR UPDATE;
    SELECT * INTO STRICT s FROM public.sales WHERE site_id=p_site_id AND id=o.sale_id FOR UPDATE;
    IF s.source IS DISTINCT FROM 'pos' OR o.metadata ? 'marketplace' OR public.is_self_service_order_items(o.items)
      OR s.payments IS DISTINCT FROM '[]'::jsonb OR (s.amount_due=s.amount AND s.amount=o.total AND o.total>0) IS NOT TRUE
      OR EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE sale_id=s.id)
      OR EXISTS (SELECT 1 FROM public.sale_orders WHERE sale_id=s.id AND id<>o.id)
      OR EXISTS (SELECT 1 FROM public.pos_checkout_attempts WHERE site_id=p_site_id AND order_id=o.id
        AND state IN ('processing','writes_started','review_required'))
      THEN RAISE SQLSTATE 'P2001'; END IF;

    IF o.status IS DISTINCT FROM 'cancelled' THEN
      -- Only act on a current, user-readable snapshot of the original order.
      -- A line match can identify an already cancelled send, never a live target.
      PERFORM 1 FROM public.shipments WHERE site_id=p_site_id AND sale_order_id=o.id ORDER BY id FOR UPDATE;
      IF p_order_id IS DISTINCT FROM o.id OR p_expected_updated_at IS NULL OR o.updated_at IS DISTINCT FROM p_expected_updated_at
        OR (o.status IN ('pending','in_progress','completed')) IS NOT TRUE OR s.status IS DISTINCT FROM 'pending'
        OR (p_location_id IS NOT NULL AND o.origin_location_id IS DISTINCT FROM p_location_id)
        OR EXISTS (SELECT 1 FROM public.shipments WHERE site_id=p_site_id AND sale_order_id=o.id AND status='delivered')
        THEN RAISE SQLSTATE 'P2001'; END IF;

      UPDATE public.sale_orders SET status='cancelled',updated_at=clock_timestamp() WHERE site_id=p_site_id AND id=o.id;
      UPDATE public.sale_order_items SET status='cancelled'
        WHERE site_id=p_site_id AND sale_order_id=o.id AND status IS DISTINCT FROM 'cancelled';
      FOR line_id IN SELECT id FROM public.sale_order_items WHERE site_id=p_site_id AND sale_order_id=o.id ORDER BY id FOR UPDATE LOOP
        receipt := public.reconcile_order_line_inventory(p_site_id,o.id,line_id,NULL,1000000000,'restock');
        IF receipt->'review_required' IS DISTINCT FROM 'false'::jsonb THEN RAISE SQLSTATE 'P2001'; END IF;
      END LOOP;
      IF line_id IS NULL AND jsonb_array_length(o.items)>0 THEN RAISE SQLSTATE 'P2001'; END IF;
      UPDATE public.reservations SET status='cancelled' WHERE site_id=p_site_id AND sale_order_item_id IN
        (SELECT id FROM public.sale_order_items WHERE site_id=p_site_id AND sale_order_id=o.id);
      UPDATE public.entitlements SET status='revoked',updated_at=clock_timestamp()
        WHERE site_id=p_site_id AND source_type='purchase' AND source_id::text=o.id::text AND status IN ('active','used');
      UPDATE public.shipments SET stock_decremented=false,status='cancelled' WHERE site_id=p_site_id AND sale_order_id=o.id;
      -- Match the Orders workflow: only a previously pending order voids its unpaid sale.
      IF o.status='pending' THEN
        UPDATE public.sales SET status='cancelled' WHERE site_id=p_site_id AND id=s.id;
      END IF;
    ELSIF (s.status IN ('pending','cancelled')) IS NOT TRUE THEN RAISE SQLSTATE 'P2001'; END IF;
  END IF;
  UPDATE public.pos_checkout_attempts SET cancelled_order=true
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
  RETURN decision || '{"orderCancelled":true}'::jsonb;
EXCEPTION WHEN SQLSTATE 'P2001' THEN
  RETURN '{"state":"review_required"}';
END;
$$;
REVOKE ALL ON FUNCTION public.pos_cancel_order_and_payment(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean,jsonb,timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_cancel_order_and_payment(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean,jsonb,timestamptz)
  TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;