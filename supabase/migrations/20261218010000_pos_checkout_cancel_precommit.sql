BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only the cancellation boundary may attest the original write-free preparation
-- shape. Never manufacture a rejected attempt for an unadmitted mutation ID.
CREATE FUNCTION public.pos_checkout_cancel_precommit(
  p_site_id uuid, p_mutation_id text, p_actor_id uuid, p_reason text,
  p_order_id uuid, p_fingerprint text, p_payment_ids uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.pos_checkout_attempts%ROWTYPE; o public.sale_orders%ROWTYPE; s public.sales%ROWTYPE;
  outcome jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Server checkout cancellation required' USING ERRCODE='42501';
  END IF;
  IF p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' OR p_order_id IS NULL
    OR coalesce(cardinality(p_payment_ids),0) NOT BETWEEN 1 AND 50
    OR (SELECT count(DISTINCT receipt_id) FROM unnest(p_payment_ids) AS receipt_id) <> cardinality(p_payment_ids) THEN
    RAISE EXCEPTION 'Invalid checkout cancellation evidence' USING ERRCODE='22023';
  END IF;
  -- Same lock order as claim/cancel/commit. No reads outside this transaction
  -- can authorize an update after a competing checkout or cash recovery wins.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_site_id::text || ':' || p_mutation_id,0));
  SELECT * INTO a FROM public.pos_checkout_attempts
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id FOR UPDATE;
  IF FOUND AND (a.actor_id IS DISTINCT FROM p_actor_id OR a.fingerprint IS DISTINCT FROM p_fingerprint
    OR a.requested_order_id IS DISTINCT FROM p_order_id OR a.order_id IS DISTINCT FROM p_order_id) THEN
    RETURN jsonb_build_object('state','identity_conflict');
  END IF;
  -- Reuse the established actor/license/location reauthorization, input guards,
  -- first-reason audit and ordinary pre-write cancellation (including retries).
  outcome := public.pos_checkout_cancel(p_site_id,p_mutation_id,p_actor_id,p_reason);
  IF outcome->>'state' IS DISTINCT FROM 'review_required' THEN RETURN outcome; END IF;

  -- The exact admitted existing-order payment can only write sale/order/receipts
  -- together with a.sale_id; finalization is downstream of that atomic commit.
  IF a.sale_id IS NOT NULL OR a.result IS NOT NULL OR a.cancelled_at IS NOT NULL THEN RETURN outcome; END IF;
  SELECT * INTO o FROM public.sale_orders WHERE site_id=p_site_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN outcome; END IF;
  SELECT * INTO s FROM public.sales WHERE site_id=p_site_id AND id=o.sale_id FOR UPDATE;
  IF NOT FOUND OR s.status IS DISTINCT FROM 'pending' OR s.payments IS DISTINCT FROM '[]'::jsonb
    OR (s.amount_due=s.amount AND s.amount=o.total AND o.total>0 AND o.status IN ('pending','in_progress','completed')) IS NOT TRUE
    OR EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE id=ANY(p_payment_ids) OR sale_id=s.id)
    OR EXISTS (SELECT 1 FROM public.pos_client_mutations WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id) THEN
    RETURN outcome;
  END IF;
  UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),
    cancelled_at=clock_timestamp(),cancelled_by=p_actor_id,cancelled_reason=p_reason,updated_at=clock_timestamp()
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
  RETURN jsonb_build_object('state','rejected','orderId',p_order_id,'saleId',NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.pos_checkout_cancel_precommit(uuid,text,uuid,text,uuid,text,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_checkout_cancel_precommit(uuid,text,uuid,text,uuid,text,uuid[]) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;